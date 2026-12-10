/**
  ******************************************************************************
  * @file    water_ctrl.c
  * @brief   수위 기반 급수 펌프 / 배수 밸브 자동 제어
  *
  * 타이밍은 RTC 기반 UTIL_TIMER를 사용하므로 STOP2 저전력 중에도 동작함.
  *   - control_timer : 주기적으로 MCU를 깨워 메인 루프에서 측정/제어 수행
  *   - valve_timer   : 밸브 데드타임/구동시간 종료를 인터럽트에서 정확히 처리
  *                     (메인 루프가 측정 중이거나 잠들어 있어도 밸브 신호가 제때 꺼짐)
  ******************************************************************************
  */
#include "water_ctrl.h"
#include "water_level.h"
#include "gpio.h"
#include "sys_app.h"
#include "stm32_timer.h"
#include "utilities_conf.h"
#include "stm32_adv_trace.h"
#include <math.h>

_Static_assert((WC_DRAIN_CLOSE_BELOW_CM < WC_PUMP_OFF_ABOVE_CM) &&
               (WC_PUMP_OFF_ABOVE_CM <= WC_DRAIN_OPEN_ABOVE_CM),
               "수위 기준 조건: DRAIN_CLOSE < PUMP_OFF <= DRAIN_OPEN");

/* 이벤트 메시지: CSV 모드에서는 CSV를 깨지 않도록 출력하지 않음 (상태는 CSV 열에 기록됨) */
#if (WC_LOG_CSV == 1)
#define WC_EVT(...)   do { } while (0)
#else
#define WC_EVT(...)   APP_PPRINTF(__VA_ARGS__)
#endif

typedef enum
{
  VALVE_PHASE_IDLE = 0,
  VALVE_PHASE_DEADTIME,
  VALVE_PHASE_TRAVEL
} ValvePhase_t;

static UTIL_TIMER_Object_t control_timer;
static UTIL_TIMER_Object_t valve_timer;
static volatile uint8_t control_due;

static volatile WaterCtrl_Valve_t valve_state  = WC_VALVE_UNKNOWN;
static volatile WaterCtrl_Valve_t valve_target = WC_VALVE_UNKNOWN;
static volatile ValvePhase_t      valve_phase  = VALVE_PHASE_IDLE;

static uint8_t  pump_on;
static uint32_t pump_on_tick;
static uint32_t pump_off_tick;
static uint8_t  pump_locked;
static uint32_t pump_lock_tick;
static uint8_t  sensor_fail_cnt;

/* 급수 상태 */
static uint8_t  fill_active;      /* 급수 사이클 진행 중 (시작 ~ 5cm 도달까지) */
static uint8_t  fill_paused;      /* 안전 정지로 대기 중 (조건 해소 시 자동 재개) */
static uint8_t  fill_hold;        /* 배수 완료 후 휴지 중 (WC_FILL_START_DELAY_MS 동안 급수 금지) */
static uint32_t fill_hold_tick;
static uint8_t  drain_pending;    /* 급수 완료 → 배수 밸브 열기 대기 중 (-15cm까지 배수 끝날 때까지 급수 금지) */

static WaterLevel_Result_t last_wl;
static uint8_t  last_wl_valid;

/* ------------------------------------------------------------------------- */
/* 밸브                                                                       */
/* ------------------------------------------------------------------------- */

static void valve_relays_off(void)
{
  Relay_Off(WC_VALVE_OPEN_RELAY);
  Relay_Off(WC_VALVE_CLOSE_RELAY);
}

/* 반대쪽을 먼저 끄고 나서 켬 → 두 선이 동시에 ON 되는 순간이 없음 */
static void valve_relays_drive(WaterCtrl_Valve_t dir)
{
  if (dir == WC_VALVE_OPEN)
  {
    Relay_Off(WC_VALVE_CLOSE_RELAY);
    Relay_On(WC_VALVE_OPEN_RELAY);
  }
  else
  {
    Relay_Off(WC_VALVE_OPEN_RELAY);
    Relay_On(WC_VALVE_CLOSE_RELAY);
  }
}

/* 인터럽트 컨텍스트에서 호출됨 */
static void OnValveTimer(void *context)
{
  (void)context;

  if (valve_phase == VALVE_PHASE_DEADTIME)
  {
    valve_relays_drive(valve_target);
    valve_phase = VALVE_PHASE_TRAVEL;
    UTIL_TIMER_SetPeriod(&valve_timer, WC_VALVE_TRAVEL_MS);
    UTIL_TIMER_Start(&valve_timer);
  }
  else if (valve_phase == VALVE_PHASE_TRAVEL)
  {
    valve_relays_off();
    valve_state = valve_target;
    valve_phase = VALVE_PHASE_IDLE;
  }
}

static void valve_command(WaterCtrl_Valve_t target)
{
  UTILS_ENTER_CRITICAL_SECTION();

  uint8_t already = (valve_phase == VALVE_PHASE_IDLE) ? (valve_state == target)
                                                      : (valve_target == target);
  if (!already)
  {
    UTIL_TIMER_Stop(&valve_timer);
    valve_relays_off();
    valve_state  = WC_VALVE_MOVING;
    valve_target = target;
    valve_phase  = VALVE_PHASE_DEADTIME;
    UTIL_TIMER_SetPeriod(&valve_timer, WC_VALVE_DEADTIME_MS);
    UTIL_TIMER_Start(&valve_timer);
  }

  UTILS_EXIT_CRITICAL_SECTION();
}

/* ------------------------------------------------------------------------- */
/* 펌프                                                                       */
/* ------------------------------------------------------------------------- */

static void pump_set(uint8_t on, uint32_t now)
{
  if (on == pump_on)
  {
    return;
  }
  Relay_Set(WC_PUMP_RELAY, on);
  pump_on = on;
  if (on)
  {
    pump_on_tick = now;
  }
  else
  {
    pump_off_tick = now;
  }
}

/* ------------------------------------------------------------------------- */
/* 로그                                                                       */
/* ------------------------------------------------------------------------- */

static const char *valve_str(WaterCtrl_Valve_t v)
{
  switch (v)
  {
    case WC_VALVE_CLOSED: return "CLOSED";
    case WC_VALVE_OPEN:   return "OPEN";
    case WC_VALVE_MOVING: return (valve_target == WC_VALVE_OPEN) ? "OPENING" : "CLOSING";
    default:              return "UNKNOWN";
  }
}

/* wl == NULL 이면 측정 실패 (거리/수위 칸은 비움) */
static void log_status(const WaterLevel_Result_t *wl)
{
#if (WC_LOG_CSV == 1)
  uint32_t t = HAL_GetTick() / 1000U;
  const char *pump  = pump_on ? "ON" : "OFF";
  const char *valve = valve_str(valve_state);
  uint8_t fault  = (sensor_fail_cnt >= WC_SENSOR_FAIL_LIMIT) ? 1U : 0U;

  if (wl == NULL)
  {
    APP_PPRINTF("%u,,,%s,%s,%u,%u,%u\r\n", (unsigned)t, pump, valve, fault, pump_locked, fill_paused);
    return;
  }
  int32_t x10 = (int32_t)lroundf(wl->level_cm * 10.0f);
  int32_t a10 = (x10 < 0) ? -x10 : x10;
  APP_PPRINTF("%u,%u,%s%d.%d,%s,%s,%u,%u,%u\r\n", (unsigned)t, wl->distance_mm,
              (x10 < 0) ? "-" : "", (int)(a10 / 10), (int)(a10 % 10),
              pump, valve, fault, pump_locked, fill_paused);
#else
  if (wl == NULL)
  {
    return;   /* 실패는 WC_EVT 메시지로 출력됨 */
  }
  /* printf가 float를 지원하지 않으므로 0.1cm 단위 정수로 출력 */
  int32_t x10 = (int32_t)lroundf(wl->level_cm * 10.0f);
  int32_t a10 = (x10 < 0) ? -x10 : x10;
  APP_PPRINTF("Water: dist=%u mm, level=%s%d.%d cm | pump=%s%s valve=%s\r\n",
              wl->distance_mm, (x10 < 0) ? "-" : "", (int)(a10 / 10), (int)(a10 % 10),
              pump_on ? "ON" : "OFF",
              pump_locked ? "(LOCKED)" : (fill_paused ? "(PAUSE)" : ""),
              valve_str(valve_state));
#endif
}

/* ------------------------------------------------------------------------- */
/* 공개 함수                                                                  */
/* ------------------------------------------------------------------------- */

static void OnControlTimer(void *context)
{
  (void)context;
  control_due = 1;
}

void WaterCtrl_Init(void)
{
  uint32_t now = HAL_GetTick();

  WaterLevel_Init();
  Relay_AllOff();

  pump_on         = 0;
  pump_off_tick   = now - WC_PUMP_MIN_OFF_MS;   /* 부팅 직후 바로 기동 가능 */
  pump_locked     = 0;
  sensor_fail_cnt = 0;

  UTIL_TIMER_Create(&valve_timer, WC_VALVE_DEADTIME_MS, UTIL_TIMER_ONESHOT, OnValveTimer, NULL);
  UTIL_TIMER_Create(&control_timer, WC_CONTROL_PERIOD_MS, UTIL_TIMER_PERIODIC, OnControlTimer, NULL);
  UTIL_TIMER_Start(&control_timer);

  /* 부팅 시 밸브 위치를 알 수 없으므로 닫기부터 수행 */
  valve_command(WC_VALVE_CLOSED);
  control_due = 1;

#if (WC_LOG_CSV == 1)
  /* CSV만 나오도록 LoRaWAN/드라이버 로그 숨김 (APP_PPRINTF는 항상 출력됨) */
  UTIL_ADV_TRACE_SetVerboseLevel(VLEVEL_OFF);
  APP_PPRINTF("\r\ntime_s,dist_mm,level_cm,pump,valve,sensor_fault,pump_locked,pump_paused\r\n");
#endif
}

void WaterCtrl_Process(void)
{
  if (!control_due)
  {
    return;
  }
  control_due = 0;

  WaterLevel_Result_t wl;
  WaterLevel_Status_t st = WaterLevel_Measure(&wl);
  uint32_t now = HAL_GetTick();

  /* ---- 센서 이상 ---- */
  if (st != WL_OK)
  {
    if (sensor_fail_cnt < 255U)
    {
      sensor_fail_cnt++;
    }
    if (sensor_fail_cnt >= WC_SENSOR_FAIL_LIMIT)
    {
      pump_set(0, now);
      if (fill_active)
      {
        fill_paused = 1;
      }
      valve_command(WC_VALVE_CLOSED);
      WC_EVT("Water: SENSOR FAULT (%d) x%u -> pump OFF, valve %s\r\n",
                  st, sensor_fail_cnt, valve_str(valve_state));
    }
    else
    {
      WC_EVT("Water read failed: %d (%u/%u)\r\n", st, sensor_fail_cnt, WC_SENSOR_FAIL_LIMIT);
    }
    log_status(NULL);
    return;
  }
  sensor_fail_cnt = 0;
  last_wl = wl;
  last_wl_valid = 1;

  float level = wl.level_cm;

  /* ---- 펌프 잠금 해제 ---- */
  if (pump_locked && ((now - pump_lock_tick) >= WC_PUMP_LOCKOUT_MS))
  {
    pump_locked = 0;
    WC_EVT("Water: pump lockout released\r\n");
  }

  /* ---- 배수 밸브 ----
   * 5cm 이상이면 펌프 즉시 OFF, 펌프가 멈춘 뒤 10분이 지나면 밸브 열기
   * 급수 완료 후에는 수위가 살짝 내려가도 10분 뒤 반드시 배수 시작 */
  if (level >= WC_DRAIN_OPEN_ABOVE_CM)
  {
    pump_set(0, now);
    if (fill_active)
    {
      fill_active = 0;
      fill_paused = 0;
      drain_pending = 1;
      WC_EVT("Water: fill done -> valve opens in %us\r\n", (unsigned)(WC_DRAIN_OPEN_DELAY_MS / 1000U));
    }
  }

  if (level <= WC_DRAIN_CLOSE_BELOW_CM)
  {
    if (drain_pending || (valve_target == WC_VALVE_OPEN))
    {
      /* 배수 완료 → 밸브 닫고 다음 급수까지 휴지 */
      fill_hold      = 1;
      fill_hold_tick = now;
      WC_EVT("Water: drain done -> fill starts in %us\r\n", (unsigned)(WC_FILL_START_DELAY_MS / 1000U));
    }
    drain_pending = 0;
    valve_command(WC_VALVE_CLOSED);
  }
  else if ((drain_pending || (level >= WC_DRAIN_OPEN_ABOVE_CM)) &&
           !pump_on &&
           ((now - pump_off_tick) >= WC_DRAIN_OPEN_DELAY_MS))
  {
    valve_command(WC_VALVE_OPEN);
  }

  /* ---- 급수 펌프 ----
   * 5cm 미만 + 밸브 닫힘이면 급수 시작 → 5cm 도달 시 종료 (중간 정지 없음)
   * (배수 중에는 밸브가 열려 있어 시작하지 않음, -15cm에서 밸브가 닫히고 10분 휴지 후 시작) */
  if (fill_hold && ((now - fill_hold_tick) >= WC_FILL_START_DELAY_MS))
  {
    fill_hold = 0;
  }

  if (!fill_active)
  {
    if ((level < WC_PUMP_OFF_ABOVE_CM) &&
        !fill_hold &&
        !drain_pending &&
        !pump_locked &&
        (valve_state == WC_VALVE_CLOSED) &&
        ((now - pump_off_tick) >= WC_PUMP_MIN_OFF_MS))
    {
      fill_active    = 1;
      fill_paused    = 0;
      pump_set(1, now);
      WC_EVT("Water: fill start\r\n");
    }
  }
  else if (level >= WC_PUMP_OFF_ABOVE_CM)
  {
    pump_set(0, now);
    fill_active = 0;
    fill_paused = 0;
    drain_pending = 1;
    WC_EVT("Water: fill done -> valve opens in %us\r\n", (unsigned)(WC_DRAIN_OPEN_DELAY_MS / 1000U));
  }
  else if (fill_paused)
  {
    /* 안전 정지 조건이 풀리면 바로 재개 (잠금은 1시간 뒤 해제됨) */
    if (!pump_locked &&
        (valve_state == WC_VALVE_CLOSED) &&
        ((now - pump_off_tick) >= WC_PUMP_MIN_OFF_MS))
    {
      fill_paused    = 0;
      pump_set(1, now);
      WC_EVT("Water: fill resume\r\n");
    }
  }
  else  /* 펌프 동작 중 */
  {
    uint8_t pause = 0;

    if (valve_state != WC_VALVE_CLOSED)
    {
      pause = 1;
    }
    else if ((now - pump_on_tick) >= WC_PUMP_MAX_RUN_MS)
    {
      pause = 1;
      pump_locked = 1;
      pump_lock_tick = now;
      WC_EVT("Water: pump max run time exceeded -> LOCKED\r\n");
    }

    if (pause)
    {
      pump_set(0, now);
      fill_paused = 1;
    }
  }

  log_status(&wl);
}

void WaterCtrl_GetStatus(WaterCtrl_Status_t *status)
{
  if (status == NULL)
  {
    return;
  }
  status->level_valid   = last_wl_valid;
  status->distance_mm   = last_wl.distance_mm;
  status->level_cm      = last_wl.level_cm;
  status->pump_on       = pump_on;
  status->pump_locked   = pump_locked;
  status->pump_paused   = fill_paused;
  status->sensor_fault  = (sensor_fail_cnt >= WC_SENSOR_FAIL_LIMIT) ? 1U : 0U;
  status->valve         = valve_state;
  status->valve_opening = (valve_target == WC_VALVE_OPEN) ? 1U : 0U;
}
