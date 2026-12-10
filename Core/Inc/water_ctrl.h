/**
  ******************************************************************************
  * @file    water_ctrl.h
  * @brief   수위 기반 급수 펌프 / 배수 밸브 자동 제어
  *
  * 장비 구성
  *   R1 : 배수 모터밸브 "열기" 선
  *   R2 : 배수 모터밸브 "닫기" 선   (R1, R2는 절대 동시에 ON 되지 않음)
  *   R3 : 급수 펌프 ON/OFF
  *
  * 수위 기준
  *   PUMP_OFF_ABOVE     ── 이 미만이고 밸브가 닫혀 있으면 급수, 이 이상이면 급수 종료
  *   DRAIN_CLOSE_BELOW  ── 이 이하로 내려오면 배수 밸브 닫기
  *   DRAIN_OPEN_ABOVE   ── 이 이상이면 배수 밸브 열기 (펌프는 강제 OFF)
  *   조건: DRAIN_CLOSE < PUMP_OFF <= DRAIN_OPEN
  *
  *   현재 설정은 "채우고 빼기 반복" 운전:
  *     5cm 미만 + 밸브 닫힘 → 펌프 ON (5cm까지 연속 급수) → 5cm 도달 → 펌프 즉시 OFF
  *     → 10분 휴지 → 밸브 열기
  *     → -15cm까지 배수 → 밸브 닫기 → 10분 휴지 → 다시 급수 ...
  *   전원 재투입 시: 밸브 닫기 후 현재 수위에서 바로 급수 재개
  *
  * 안전 규칙
  *   - 부팅 시 모든 릴레이 OFF 후 밸브 닫기부터 수행
  *   - 밸브가 완전히 닫힌 상태에서만 펌프 ON (급수/배수 동시 동작 방지)
  *   - 밸브 방향 전환 시 양쪽 OFF 후 데드타임을 두고 구동, 이동시간 후 자동 OFF
  *   - 펌프 최대 연속 운전시간 초과 → OFF 후 일정 시간 잠금 (급수 불량/센서 이상 의심)
  *   - 펌프 정지 후 최소 정지시간 동안 재기동 금지
  *   - 수위 측정 연속 실패 → 펌프 OFF, 밸브 닫기
  ******************************************************************************
  */
#ifndef __WATER_CTRL_H__
#define __WATER_CTRL_H__

#ifdef __cplusplus
extern "C" {
#endif

#include <stdint.h>

/* ---- 수위 기준 (cm) : 현장에 맞게 수정 ---- */
#define WC_PUMP_OFF_ABOVE_CM       5.0f
#define WC_DRAIN_CLOSE_BELOW_CM    (-15.0f)
#define WC_DRAIN_OPEN_ABOVE_CM     5.0f

/* ---- 시간 설정 (ms) ---- */
#define WC_CONTROL_PERIOD_MS       1000U                 /* 측정/제어 주기 */
#define WC_VALVE_TRAVEL_MS         15000U                /* 밸브 완전 열림/닫힘 소요시간 (사양 10초 + 여유 5초) */
#define WC_VALVE_DEADTIME_MS       500U                  /* 방향 전환 전 양쪽 OFF 유지 시간 */
#define WC_PUMP_MAX_RUN_MS         (30U * 60U * 1000U)   /* 펌프 최대 연속 운전 30분 */
#define WC_PUMP_MIN_OFF_MS         (60U * 1000U)         /* 펌프 최소 정지 1분 */
#define WC_DRAIN_OPEN_DELAY_MS     (10U * 60U * 1000U)   /* 급수 완료(펌프 정지) 후 배수 밸브 열기까지 휴지 10분 */
#define WC_FILL_START_DELAY_MS     (10U * 60U * 1000U)   /* 배수 완료(밸브 닫힘) 후 다음 급수까지 휴지 10분 */
#define WC_PUMP_LOCKOUT_MS         (60U * 60U * 1000U)   /* 최대 운전 초과 시 잠금 1시간 */
#define WC_SENSOR_FAIL_LIMIT       5U                    /* 연속 측정 실패 허용 횟수 */

/* ---- 로그 형식 ----
 * 1 = CSV (부팅 시 헤더 1줄 + 측정마다 1줄, LoRaWAN/드라이버 로그는 숨김)
 *     time_s,dist_mm,level_cm,pump,valve,sensor_fault,pump_locked,pump_paused
 * 0 = 기존 사람이 읽는 로그 (Water: dist=... 및 이벤트 메시지, LoRaWAN 로그 포함) */
#define WC_LOG_CSV                 1

/* ---- 릴레이 배선 ---- */
#define WC_VALVE_OPEN_RELAY        RELAY_1
#define WC_VALVE_CLOSE_RELAY       RELAY_2
#define WC_PUMP_RELAY              RELAY_3

typedef enum
{
  WC_VALVE_UNKNOWN = 0,
  WC_VALVE_CLOSED,
  WC_VALVE_OPEN,
  WC_VALVE_MOVING
} WaterCtrl_Valve_t;

/* 업링크 등 외부 보고용 상태 스냅샷 */
typedef struct
{
  uint8_t  level_valid;     /* 한 번이라도 측정 성공했으면 1 */
  uint16_t distance_mm;     /* 마지막 정상 측정 거리 */
  float    level_cm;        /* 마지막 정상 측정 수위 */
  uint8_t  pump_on;
  uint8_t  pump_locked;
  uint8_t  pump_paused;     /* 급수 중 안전 정지로 대기 중 (잠금/센서 고장/밸브 미닫힘) */
  uint8_t  sensor_fault;    /* 연속 실패 한도 초과 상태 */
  WaterCtrl_Valve_t valve;  /* 밸브 상태 */
  uint8_t  valve_opening;   /* valve == MOVING일 때: 1=열리는 중, 0=닫히는 중 */
} WaterCtrl_Status_t;

/* MX_LoRaWAN_Init() 이후 호출 (타이머 서버 초기화 필요) */
void WaterCtrl_Init(void);

/* 메인 루프에서 매번 호출 - 제어 주기가 되면 측정 및 제어 수행 */
void WaterCtrl_Process(void);

/* 현재 상태 조회 */
void WaterCtrl_GetStatus(WaterCtrl_Status_t *status);

#ifdef __cplusplus
}
#endif

#endif /* __WATER_CTRL_H__ */
