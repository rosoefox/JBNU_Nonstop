# Nonstop · 논 물관리 탄소 MRV 플랫폼

전북대학교 × 한국국토정보공사(LX) 산학 캡스톤 프로젝트.
AWD(Alternate Wetting and Drying, 물 걸러대기) 논의 수위를 IoT 센서로 측정하고, 웹에서 관제하며,
메탄 감축량을 Gold Standard 방법론에 맞춘 MRV 보고서로 자동 산출합니다.

- 웹: https://jbnu-nonstop.vercel.app
- API 문서: https://nonstop-backend-9nxc.onrender.com/docs
- 표준 API (OGC SensorThings v1.1): https://nonstop-backend-9nxc.onrender.com/v1.1
- 펌웨어(STM32WL55): `firmware` 브랜치 참고 (배선·설정·제어 기준은 해당 브랜치 README)
- 자세한 설치·운영 방법: 인수인계 가이드

## 구조

```
수위 센서(초음파 A02YYUW + STM32WL) ──LoRaWAN──▶ 게이트웨이(RAK7268V2, 내장 네트워크 서버)
                                                        │ HTTP 연동 (POST /lorawan/uplink)
                                                        ▼
        웹(frontend-v2, Vercel) ◀──REST── 서버(FastAPI, Render) ──▶ DB(Supabase PostgreSQL + PostGIS)
                                                        │
                                                        └──▶ Google Earth Engine (Sentinel-1 SAR)
```

| 폴더 | 내용 |
|---|---|
| `backend/` | FastAPI 서버: 필지·센서·수위·알림·AWD 지표·MRV 계산, GS 보고서(docx), OGC SensorThings API v1.1, LoRaWAN 수신, Sentinel-1 분석 |
| `frontend-v2/` | 웹 (React + Vite + Tailwind + TanStack Query) |
| `config.json` | Sentinel-1 분석 설정 (GEE 프로젝트, 판정 기준값). 비밀 정보 없음 |

### backend/app

| 파일 | 역할 |
|---|---|
| `main.py` | 필지·센서·측정·알림 API, 낙수 판정, AWD 지표, MRV 감축량 계산 |
| `gs_report.py` | Gold Standard 모니터링 보고서 양식(v2.0 docx)에 계산 결과 채우기 |
| `lorawan.py` | 게이트웨이 업링크 JSON → 수위로 변환해 저장 |
| `sensorthings.py` | OGC SensorThings API v1.1 (조회 + 관측값 등록) |
| `satellite.py`, `satellite_core.py` | Sentinel-1 VV 후방산란 시계열·담수/낙수 판정 |
| `settings.py` | 운영/실험 모드 전환 |
| `db.py` | DB 연결 |

### 웹 화면

| 메뉴 | 내용 |
|---|---|
| 대시보드 (`/fields/:id`) | 논 하나의 지도·실시간 카메라·수위 그래프·센서·AWD 지표·알림 |
| 관제 (`/`) | 모든 필지를 상태 색으로 지도에 표시, 미해결 알림 |
| 알림 (`/alerts`) | 미해결 알림 확인, 조치 내용 남기고 해결 처리 |
| MRV 보고서 (`/mrv`) | 재배기간·영농 정보 입력 → 감축량 보고서, GS 양식 docx 내려받기 |
| 위성 검증 (`/validation`) | Sentinel-1 SAR로 필지의 담수·낙수 교차검증 |
| 관리 (`/admin`) | 논·센서 등록, V-WORLD 필지 연결, 펌프 연결·사용 여부, 표준 API 안내 |

## 핵심 판정 기준

| 항목 | 기준 |
|---|---|
| 수위 상태 | 담수 0 ~ +5cm, 과담수 +5cm 초과, 습윤 −14 ~ 0cm, 건조 −14cm 이하 |
| 낙수 1회 | 수위가 −15cm에 도달 (센서 오차 1cm 허용 → −14cm 이하), +4cm 이상으로 다시 채워져야 다음 낙수를 셈. 앞뒤 값과 모두 8cm 넘게 튄 한 점은 제외 |
| 물관리 계수 SF_w | 낙수 0회 1.0 (상시담수) / 1회 0.71 / 2회 이상 0.55 (AWD) |
| 준수율 | −15cm 도달 후 24시간 안에 재관개를 시작한 낙수 비율 |
| 데이터 수집 가동률 | 측정 기간을 업링크 주기 칸으로 나눠 데이터가 1건 이상 들어온 칸의 비율 (목표 90%). 사용 안 함으로 바꾼 센서는 마지막 측정까지만 셈 |

### 감축량 (Gold Standard AWD 방법론, IPCC 기본값 간이법)

```
EF_BL = EF_c × 1.0  × SF_p × SF_o        (기준: 상시담수)
EF_P  = EF_c × SF_w × SF_p × SF_o        (사업: AWD)
감축량 = (EF_BL − EF_P) × 면적(ha) × 재배일수 × 10⁻³ × GWP(28) × (1 − 불확도 15%)   [tCO2e]
```

EF_c = 1.83 kgCH4/ha/day (한국 기본값). SF_p(작기 전 물관리)·SF_o(유기물 투입)는 보고서 화면에서 입력합니다.

## 센서 정확도 (모형 논, 줄자 비교)

| 평가 지표 | 결과 |
|---|---|
| 표본 수(N) | 100개 |
| MAE (평균절대오차) | 0.208 cm |
| MSE (평균제곱오차) | 약 0.0571 cm² |
| RMSE (평균제곱근오차) | 0.239 cm |

## 알림

알림은 별도 스케줄러 없이 알림·관제 화면을 열 때 서버가 측정값을 보고 만듭니다.

| 알림 | 운영 모드 | 실험 모드 |
|---|---|---|
| 재관개 필요 (펌프 없는 센서) / 재관개 실패 (펌프 연결 센서) | −15cm 이하가 6시간 지속 | 10분 지속 |
| 수위 높음 | +5cm 초과가 6시간 지속 | 10분 지속 |
| 통신 끊김 | 30분 넘게 측정값 없음 (사용 안 함 센서 제외) | 10분 |

**실험 모드**는 짧은 시간 안에 낙수·재관개를 반복하는 시연·실험용입니다. 왼쪽 메뉴에서 켜고 끄며,
켜면 실험 데이터만, 끄면 실제 운영 데이터만 화면에 보입니다 (논·센서·측정·알림 모두 `is_experiment`로 구분).

## LoRaWAN 수신

게이트웨이의 HTTP 연동 주소를 `https://<서버>/lorawan/uplink?token=<LORAWAN_WEBHOOK_TOKEN>`으로 지정합니다.
DevEUI가 관리 화면에 등록된 센서의 데이터만 저장합니다.

| 페이로드 | 내용 (부호 있는 16비트 빅엔디언) |
|---|---|
| 7바이트 (현재 펌웨어) | 0\~1: 초음파 거리(mm), 2\~3: 보드가 계산한 수위(mm), 4: 펌프 동작 |
| 2\~3바이트 (초기 형식) | 0\~1: 수위(mm), 2: 펌프 상태 |

측정 실패(−999, 센서 범위 밖 거리)는 저장하지 않고, 원본 메시지는 `sensor_logs.raw`에 그대로 보관합니다.

## DB (Supabase PostgreSQL + PostGIS)

| 표 | 내용 |
|---|---|
| `fields` | 논: 이름, 좌표, 사업 면적(`area_ha`), V-WORLD 필지 경계(`boundary`)·PNU·지번 |
| `nodes` | 센서: 논, DevEUI, 좌표, 펌프 연결(`has_pump`), 사용 여부(`is_active`) |
| `sensor_logs` | 측정값: 수위(cm), 측정 시각, 원본 메시지(`raw`) |
| `alerts` | 알림: 종류, 수위, 해결 여부·조치 내용 |
| `app_settings` | 실험 모드 등 웹에서 바꾸는 설정 |

`app_settings`를 뺀 표에는 `is_experiment`(실험 데이터 여부)가 있습니다. 위치는 OGC Simple Features(WGS84)로 저장합니다.

## 실행

**서버**
```bash
cd backend
python -m venv venv
venv/Scripts/pip install -r requirements.txt   # macOS/Linux: venv/bin/pip
cp .env.example .env                           # DATABASE_URL 입력
venv/Scripts/python -m uvicorn app.main:app --port 8000
```

**웹**
```bash
cd frontend-v2
npm install
cp .env.example .env                           # VITE_API_URL, V-WORLD 키 입력
npm run dev                                    # http://localhost:5173
```

## Sentinel-1 위성 검증

'위성 검증' 화면에서 등록된 필지를 고르거나 지도에 다각형을 그리면, 해당 영역의 Sentinel-1 SAR 관측값(VV 후방산란 중앙값, dB)을 날짜별로 보여주고 담수·낙수를 판정합니다.

| VV 중앙값 | 판정 |
|---|---|
| −14 dB 이하 | 담수 |
| −14 ~ −12 dB | 습윤 |
| −12 dB 이상 | 낙수 |

- 기준값은 실측으로 검증하지 않은 **시범 규칙**입니다 (`config.json`에서 조정).
- 벼가 자라는 7월 이후에는 반사가 강해져 판정을 신뢰하기 어려워, **5월 ~ 7월 초** 분석을 권장합니다.
- 수위(cm)를 직접 재는 값이 아니며, 센서 측정을 보조하는 광역 검증 지표입니다.

**키 설정**
1. Google Cloud 서비스 계정 JSON 키를 받아 저장소 맨 위(`config.json`과 같은 폴더)에 둡니다. 파일 이름은 `config.json`의 `service_account_key_file`과 같아야 합니다.
2. 다른 위치에 두려면 `backend/.env`에 `EE_SERVICE_ACCOUNT_KEY_FILE=<경로>`를 지정합니다.
3. **키 파일은 절대 Git에 올리지 않습니다** (`.gitignore`에 등록됨).

## 배포

| 서비스 | 설정 |
|---|---|
| Render (backend) | 환경 변수 `DATABASE_URL`, `CORS_ORIGINS`, `LORAWAN_WEBHOOK_TOKEN`. 위성 분석용 키는 **Secret Files**에 올리고 `EE_SERVICE_ACCOUNT_KEY_FILE=/etc/secrets/<파일 이름>` 지정 |
| Vercel (frontend-v2) | Root Directory `frontend-v2`, 환경 변수 `VITE_API_URL`, `VITE_VWORLD_KEY` (선택: `VITE_VWORLD_DOMAIN`, `VITE_CAMERA_ID`, `VITE_CAMERA_FIELD_ID`) |
