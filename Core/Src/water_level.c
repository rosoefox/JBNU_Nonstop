/**
  ******************************************************************************
  * @file    water_level.c
  * @brief   초음파 거리센서(UART) 기반 수위 측정 및 현장 보정
  *
  * 센서 프레임 형식 (A02YYUW 계열, 9600bps)
  *   [0] 0xFF (헤더)
  *   [1] 거리 상위 바이트
  *   [2] 거리 하위 바이트      → 거리(mm) = [1] << 8 | [2]
  *   [3] 체크섬 = ([0] + [1] + [2]) & 0xFF
  *   센서 형식이 다르면 WaterLevel_ParseFrames()만 수정하면 됨
  ******************************************************************************
  */
#include "water_level.h"
#include "usart.h"
#include <math.h>

#define WL_FRAME_SIZE      4U
#define WL_FRAME_HEADER    0xFFU

/* 프레임 경계가 어긋나도 WL_MAX_SAMPLES개를 얻을 수 있도록 1프레임 여유 */
#define WL_RX_BUF_SIZE     ((WL_MAX_SAMPLES + 1U) * WL_FRAME_SIZE)
/* 센서 출력 주기 ~100ms 기준, 6프레임 수신에 충분한 시간 */
#define WL_RX_TIMEOUT_MS   1000U

static WaterLevel_Calib_t wl_calib;

void WaterLevel_Init(void)
{
  wl_calib.install_height_cm = WL_DEFAULT_INSTALL_HEIGHT_CM;
  wl_calib.scale = WL_DEFAULT_SCALE;
}

uint8_t WaterLevel_ParseFrames(const uint8_t *buf, uint16_t len, uint16_t *out_mm, uint8_t max_out)
{
  uint8_t count = 0;
  uint16_t i = 0;

  while ((i + WL_FRAME_SIZE <= len) && (count < max_out))
  {
    if (buf[i] == WL_FRAME_HEADER)
    {
      uint8_t sum = (uint8_t)(buf[i] + buf[i + 1] + buf[i + 2]);
      if (sum == buf[i + 3])
      {
        uint16_t mm = (uint16_t)((buf[i + 1] << 8) | buf[i + 2]);
        if ((mm >= WL_SENSOR_MIN_MM) && (mm <= WL_SENSOR_MAX_MM))
        {
          out_mm[count++] = mm;
        }
        i += WL_FRAME_SIZE;
        continue;
      }
    }
    i++;  /* 헤더/체크섬 불일치 → 한 바이트 밀어서 다시 동기화 */
  }
  return count;
}

static uint16_t median_u16(uint16_t *v, uint8_t n)
{
  /* 삽입 정렬 (n <= WL_MAX_SAMPLES) */
  for (uint8_t i = 1; i < n; i++)
  {
    uint16_t key = v[i];
    int8_t j = (int8_t)i - 1;
    while ((j >= 0) && (v[j] > key))
    {
      v[j + 1] = v[j];
      j--;
    }
    v[j + 1] = key;
  }
  return v[n / 2U];
}

WaterLevel_Status_t WaterLevel_Measure(WaterLevel_Result_t *out)
{
  uint8_t rx[WL_RX_BUF_SIZE];
  uint16_t samples[WL_MAX_SAMPLES];

  if (out == NULL)
  {
    return WL_ERR_PARAM;
  }

  /* 센서는 계속 송신하므로 측정 사이에 쌓인 오버런/잔여 데이터 제거 */
  __HAL_UART_CLEAR_FLAG(&huart1, UART_CLEAR_OREF | UART_CLEAR_NEF | UART_CLEAR_FEF);
  __HAL_UART_SEND_REQ(&huart1, UART_RXDATA_FLUSH_REQUEST);

  HAL_StatusTypeDef st = HAL_UART_Receive(&huart1, rx, sizeof(rx), WL_RX_TIMEOUT_MS);
  if ((st != HAL_OK) && (st != HAL_TIMEOUT))
  {
    return WL_ERR_UART;
  }

  /* 타임아웃이어도 그때까지 받은 바이트는 사용 */
  uint16_t received = (st == HAL_OK) ? sizeof(rx) : (uint16_t)(sizeof(rx) - huart1.RxXferCount);

  uint8_t n = WaterLevel_ParseFrames(rx, received, samples, WL_MAX_SAMPLES);
  if (n == 0U)
  {
    return WL_ERR_NO_FRAME;
  }

  out->distance_mm  = median_u16(samples, n);
  out->distance_cm  = (float)out->distance_mm / 10.0f;
  out->level_cm     = WaterLevel_DistanceToLevel(out->distance_cm);
  out->valid_frames = n;
  return WL_OK;
}

float WaterLevel_DistanceToLevel(float distance_cm)
{
  return wl_calib.install_height_cm - (distance_cm * wl_calib.scale);
}

void WaterLevel_GetCalib(WaterLevel_Calib_t *calib)
{
  if (calib != NULL)
  {
    *calib = wl_calib;
  }
}

WaterLevel_Status_t WaterLevel_SetCalib(const WaterLevel_Calib_t *calib)
{
  /* scale은 ±20% 이내만 허용 (그 이상이면 입력 오류일 가능성이 큼) */
  if ((calib == NULL) || (calib->install_height_cm <= 0.0f) ||
      (calib->scale < 0.8f) || (calib->scale > 1.2f))
  {
    return WL_ERR_PARAM;
  }
  wl_calib = *calib;
  return WL_OK;
}

WaterLevel_Status_t WaterLevel_CalibrateOnePoint(float actual_level_cm)
{
  WaterLevel_Result_t r;
  WaterLevel_Status_t st = WaterLevel_Measure(&r);
  if (st != WL_OK)
  {
    return st;
  }

  WaterLevel_Calib_t c = wl_calib;
  c.install_height_cm = actual_level_cm + (r.distance_cm * c.scale);
  return WaterLevel_SetCalib(&c);
}

WaterLevel_Status_t WaterLevel_CalibrateTwoPoint(float dist1_cm, float level1_cm,
                                                 float dist2_cm, float level2_cm)
{
  /* 두 점의 거리 차가 너무 작으면 scale 오차가 커짐 */
  if (fabsf(dist1_cm - dist2_cm) < 5.0f)
  {
    return WL_ERR_PARAM;
  }

  /* level = H - d * s  →  s = (level1 - level2) / (d2 - d1),  H = level1 + d1 * s */
  WaterLevel_Calib_t c;
  c.scale = (level1_cm - level2_cm) / (dist2_cm - dist1_cm);
  c.install_height_cm = level1_cm + (dist1_cm * c.scale);
  return WaterLevel_SetCalib(&c);
}
