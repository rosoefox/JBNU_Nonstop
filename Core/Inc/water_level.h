/**
  ******************************************************************************
  * @file    water_level.h
  * @brief   초음파 거리센서(UART) 기반 수위 측정 및 현장 보정
  *
  * 설치 구조 (센서가 위에서 수면을 내려다봄)
  *
  *      [센서]  ─┬─────────────
  *               │ distance (센서가 측정한 거리)
  *      ~~~~~~~ ─┼─ 수면 ─────   ─┬─
  *               │                │ level (수위)
  *      ======= ─┴─ 수위 0점 ──   ─┴─
  *
  *   install_height = 센서 측정면 ~ 수위 0점까지 거리
  *   level_cm       = install_height_cm - distance_cm * scale
  *
  * 보정 방법
  *   - 1점 보정: 수위표 등으로 실제 수위를 재고 WaterLevel_CalibrateOnePoint(실제수위)
  *               -> install_height 자동 계산 (scale 유지)
  *   - 2점 보정: 서로 다른 두 수위에서 (센서거리, 실제수위) 쌍을 기록해
  *               WaterLevel_CalibrateTwoPoint() -> install_height, scale 모두 계산
  ******************************************************************************
  */
#ifndef __WATER_LEVEL_H__
#define __WATER_LEVEL_H__

#ifdef __cplusplus
extern "C" {
#endif

#include <stdint.h>

/* 설치 전 기본값 (현장 보정 전까지 사용) */
#define WL_DEFAULT_INSTALL_HEIGHT_CM   17.1f    /* 보정: dist 321mm 일 때 실제 수위 -15cm */
#define WL_DEFAULT_SCALE               1.0f

/* 센서 유효 측정 범위 (mm) - 사각지대/최대거리 밖의 값은 버림 */
#define WL_SENSOR_MIN_MM               30U
#define WL_SENSOR_MAX_MM               4500U

/* 한 번 측정 시 수집할 최대 프레임 수 (중앙값 필터) */
#define WL_MAX_SAMPLES                 5U

typedef enum
{
  WL_OK = 0,
  WL_ERR_UART,       /* UART 수신 오류 */
  WL_ERR_NO_FRAME,   /* 유효한 프레임 없음 (배선/전원/센서 확인) */
  WL_ERR_PARAM       /* 잘못된 보정 입력 */
} WaterLevel_Status_t;

typedef struct
{
  float install_height_cm;   /* 센서 측정면 ~ 수위 0점까지 거리 */
  float scale;               /* 거리 보정 계수 (기본 1.0) */
} WaterLevel_Calib_t;

typedef struct
{
  uint16_t distance_mm;      /* 센서 원시 거리 (중앙값) */
  float    distance_cm;      /* scale 적용 전 거리 */
  float    level_cm;         /* 보정 적용된 수위 (음수면 0점 아래 → 보정 확인 필요) */
  uint8_t  valid_frames;     /* 중앙값 계산에 사용된 프레임 수 */
} WaterLevel_Result_t;

void WaterLevel_Init(void);

/* 센서에서 여러 프레임을 받아 중앙값 거리 → 수위(cm) 계산 */
WaterLevel_Status_t WaterLevel_Measure(WaterLevel_Result_t *out);

/* 거리(cm) → 수위(cm) 변환 (현재 보정값 적용) */
float WaterLevel_DistanceToLevel(float distance_cm);

/* 수신 버퍼에서 유효 프레임(0xFF,H,L,SUM)을 찾아 거리(mm) 추출, 찾은 개수 반환 */
uint8_t WaterLevel_ParseFrames(const uint8_t *buf, uint16_t len, uint16_t *out_mm, uint8_t max_out);

/* 보정값 조회/설정 */
void WaterLevel_GetCalib(WaterLevel_Calib_t *calib);
WaterLevel_Status_t WaterLevel_SetCalib(const WaterLevel_Calib_t *calib);

/* 1점 보정: 지금 측정한 거리와 실제 수위로 install_height 계산 */
WaterLevel_Status_t WaterLevel_CalibrateOnePoint(float actual_level_cm);

/* 2점 보정: (거리1, 실제수위1), (거리2, 실제수위2)로 install_height, scale 계산 */
WaterLevel_Status_t WaterLevel_CalibrateTwoPoint(float dist1_cm, float level1_cm,
                                                 float dist2_cm, float level2_cm);

#ifdef __cplusplus
}
#endif

#endif /* __WATER_LEVEL_H__ */
