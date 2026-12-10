# 수위 자동 제어 LoRaWAN 노드 (STM32WL55)

초음파 센서로 수위를 재서 급수 펌프와 배수 모터밸브를 자동으로 제어하고, 상태를 LoRaWAN(KR920)으로 보내는 펌웨어입니다.
ST의 `LoRaWAN_End_Node_LBM`(LoRa Basics Modem) 예제를 바탕으로 만들었습니다.

---

## 1. 사용 장비 및 핀

### 장비 목록

| 장비 | 용도 |
|---|---|
| NUCLEO-WL55JC1 (STM32WL55JC) | 메인 보드, LoRa 무선 내장 |
| 초음파 거리센서 (A02YYUW 계열, UART 출력) | 수면까지 거리 측정 |
| 릴레이 모듈 3채널 (Active-Low) | 밸브 열기/닫기, 펌프 ON/OFF |
| 배수 모터밸브 (열기선/닫기선 방식, 동작시간 약 10초) | 배수 |
| 급수 펌프 | 급수 |

### 핀 배선

| 연결 | 보드 표기 | MCU 핀 | 설정 |
|---|---|---|---|
| 센서 TX (흰색) | D0 | PB7 | USART1 RX, 9600bps |
| 센서 RX (노랑, 선택) | D1 | PB6 | USART1 TX (비워 두면 처리값 출력 모드) |
| 센서 전원 제어 (선택) | D4 | PB5 | `SENSOR_PWR`, 부팅 시 High |
| 센서 VCC (빨강) / GND (검정) | 5V / GND | - | |
| 릴레이 IN1 (R1) | D10 | PA4 | 배수밸브 **열기** 선 |
| 릴레이 IN2 (R2) | D11 | PA7 | 배수밸브 **닫기** 선 |
| 릴레이 IN3 (R3) | D12 | PA6 | 급수 **펌프** |
| 릴레이 VCC / GND | 5V / GND | - | JD-VCC 점퍼는 끼운 상태 |
| 디버그 로그 | USB (ST-LINK VCP) | PA2/PA3 | USART2, 115200bps |

- 릴레이는 **LOW일 때 ON**입니다. 부팅 직후에는 세 핀 모두 High(OFF)입니다.
- R1과 R2는 코드에서 절대 동시에 켜지지 않습니다.
- 센서, 릴레이, 보드의 GND는 모두 공통으로 연결합니다.
- 핀 정의: [Core/Inc/main.h](Core/Inc/main.h), 릴레이 함수: [Core/Src/gpio.c](Core/Src/gpio.c), 릴레이 역할 지정: [Core/Inc/water_ctrl.h](Core/Inc/water_ctrl.h) (`WC_VALVE_OPEN_RELAY` 등)

---

## 2. 설정값 위치와 현재 값

### 주파수 / LoRaWAN

| 항목 | 현재 값 | 위치 |
|---|---|---|
| 지역(주파수 대역) | **KR920** (920.9 ~ 923.3 MHz) | [LoRaWAN/App/lora_app.h](LoRaWAN/App/lora_app.h) `ACTIVE_REGION` |
| 기본 채널 (조인) | 922.1 / 922.3 / 922.5 MHz | 스택 내부 `region_kr_920_defs.h` (수정 불필요) |
| RX2 수신 주파수 | 921.9 MHz | 스택 내부 `region_kr_920_defs.h` |
| 최대 송신 출력 | 14 dBm EIRP | 스택 내부 `region_kr_920_defs.h` |
| 업링크 주기 | **10초** | [LoRaWAN/App/lora_app.h](LoRaWAN/App/lora_app.h) `APP_TX_DUTYCYCLE` (초 단위) |
| 업링크 포트 | 2 | [LoRaWAN/App/lora_app.h](LoRaWAN/App/lora_app.h) `LORAWAN_USER_APP_PORT` |
| 접속 방식 | OTAA, Class A, LoRaWAN 1.0.4 | |
| DevEUI | 칩 고유 ID로 자동 생성 (예: `0080E115061BF02C`) | [LoRaWAN/App/lora_app.c](LoRaWAN/App/lora_app.c) `GetUniqueId()` |
| JoinEUI / AppKey | `0101010101010101` / `2B7E151628AED2A6ABF7158809CF4F3C` (ST 예제 기본값) | [LoRaWAN/App/se-identity.h](LoRaWAN/App/se-identity.h) |

네트워크 서버에는 위 DevEUI, JoinEUI, AppKey를 똑같이 등록해야 조인됩니다. 운영 시에는 AppKey를 바꾸는 것을 권장합니다.

### 수위 환산 (보정)

| 항목 | 현재 값 | 위치 |
|---|---|---|
| 설치 높이 | **16.4 cm** (dist 84 mm일 때 수위 8 cm로 보정) | [Core/Inc/water_level.h](Core/Inc/water_level.h) `WL_DEFAULT_INSTALL_HEIGHT_CM` |
| 거리 계수 | 1.0 | 같은 파일 `WL_DEFAULT_SCALE` |
| 센서 유효 거리 | 30 ~ 4500 mm (밖의 값은 버림) | 같은 파일 `WL_SENSOR_MIN_MM`, `WL_SENSOR_MAX_MM` |

```
수위(cm) = 설치높이(cm) - 거리(mm) / 10
```

- 보정 방법: 어떤 거리(dist)일 때 실제 수위를 재서 `설치높이 = 실제수위 + dist/10` 으로 넣습니다.
  예) dist 84 mm에서 실제 8 cm → 8 + 8.4 = 16.4
- 센서는 30 mm보다 가까우면 측정하지 못하므로, 현재 설정에서 측정 가능한 최고 수위는 약 **+13.4 cm**입니다.

### 최고 / 최저 수위 (제어 기준)

| 항목 | 현재 값 | 해당 거리 | 위치 |
|---|---|---|---|
| 최고 수위: 펌프 정지 | **+5 cm** | 114 mm | [Core/Inc/water_ctrl.h](Core/Inc/water_ctrl.h) `WC_PUMP_OFF_ABOVE_CM` |
| 최고 수위: 배수 밸브 열기 | **+5 cm** | 114 mm | 같은 파일 `WC_DRAIN_OPEN_ABOVE_CM` |
| 최저 수위: 배수 밸브 닫기 | **-15 cm** | 314 mm | 같은 파일 `WC_DRAIN_CLOSE_BELOW_CM` |

조건: `DRAIN_CLOSE < PUMP_OFF <= DRAIN_OPEN` (어기면 컴파일 에러).

### 시간

모두 [Core/Inc/water_ctrl.h](Core/Inc/water_ctrl.h)에 있습니다 (단위 ms).

| 항목 | 현재 값 | 이름 |
|---|---|---|
| 측정/제어 주기 | 1초 | `WC_CONTROL_PERIOD_MS` |
| 급수 완료 후 배수 시작까지 휴지 | **10분** | `WC_DRAIN_OPEN_DELAY_MS` |
| 배수 완료 후 급수 시작까지 휴지 | **10분** | `WC_FILL_START_DELAY_MS` |
| 밸브 구동 시간 (열림/닫힘) | 15초 (사양 10초 + 여유 5초) | `WC_VALVE_TRAVEL_MS` |
| 밸브 방향 전환 데드타임 | 0.5초 | `WC_VALVE_DEADTIME_MS` |
| 펌프 최소 정지 시간 | 1분 | `WC_PUMP_MIN_OFF_MS` |
| 펌프 최대 연속 운전 | 30분 (넘으면 잠금) | `WC_PUMP_MAX_RUN_MS` |
| 펌프 잠금 해제까지 | 1시간 | `WC_PUMP_LOCKOUT_MS` |
| 센서 연속 실패 허용 | 5회 (넘으면 펌프 OFF, 밸브 닫기) | `WC_SENSOR_FAIL_LIMIT` |

---

## 3. 동작 방식

```
[밸브 닫힘] 수위 < +5cm → 펌프 ON (급수)
      ↓ +5cm 도달
펌프 즉시 OFF → 10분 휴지 → 배수 밸브 열기 (배수)
      ↓ -15cm 도달
배수 밸브 닫기 → 10분 휴지 → 다시 급수 ...
```

- 부팅하면 릴레이를 모두 끄고 밸브부터 닫은 뒤, 현재 수위가 +5 cm 미만이면 바로 급수합니다. (휴지 시간은 재부팅 시 초기화)
- 밸브가 완전히 닫혀 있을 때만 펌프가 켜집니다.
- 안전 정지: 펌프 30분 연속 운전 시 1시간 잠금, 센서 5회 연속 실패 시 펌프 OFF + 밸브 닫기.
- 제어 코드: [Core/Src/water_ctrl.c](Core/Src/water_ctrl.c), 센서 읽기: [Core/Src/water_level.c](Core/Src/water_level.c)

---

## 4. LoRa 업링크 데이터 (포트 2, 7바이트)

| 바이트 | 내용 | 비고 |
|---|---|---|
| 0-1 | 거리 mm (uint16, big-endian) | 0xFFFF = 측정값 없음 |
| 2-3 | 수위 ×0.1 cm (int16, big-endian) | 0x7FFF = 측정값 없음 |
| 4 | 펌프 | 0 = OFF, 1 = ON |
| 5 | 밸브 | 0 알수없음, 1 닫힘, 2 열림, 3 여는중, 4 닫는중 |
| 6 | 플래그 | bit0 센서 고장, bit1 펌프 잠금, bit2 안전정지 대기 |

예) `00 54 00 50 00 01 00` → 거리 84 mm, 수위 8.0 cm, 펌프 OFF, 밸브 닫힘

인코딩 코드: [LoRaWAN/App/lora_app.c](LoRaWAN/App/lora_app.c) `SendTxData()`

---

## 5. 시리얼 로그 (CSV)

USB(ST-LINK) 가상 COM 포트, 115200bps로 측정마다 한 줄씩 나옵니다. 헤더는 부팅 시 자동 출력됩니다.

```
time_s,dist_mm,level_cm,pump,valve,sensor_fault,pump_locked,pump_paused
```

- macOS에서 파일로 저장: `screen -L /dev/tty.usbmodemXXXX 115200` (현재 폴더에 `screenlog.0` 생성)
- 사람이 읽는 로그와 LoRaWAN 로그(조인 등)를 보려면 [Core/Inc/water_ctrl.h](Core/Inc/water_ctrl.h)에서 `WC_LOG_CSV`를 0으로 바꿉니다.

---

## 6. 빌드 및 플래시

```sh
cmake --build build/Debug
STM32_Programmer_CLI -c port=SWD mode=UR -w build/Debug/LoRaWAN_End_Node_LBM.elf -v -rst
```

- 저전력(STOP2) 모드에서 SWD 연결이 끊기므로 `mode=UR`(Connect under reset)이 필요합니다.
- 새 소스 파일은 루트 [CMakeLists.txt](CMakeLists.txt)에 추가합니다.
