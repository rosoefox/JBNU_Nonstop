/// <reference types="vite/client" />

// .env에 넣는 값 (frontend-v2/.env.example 참고)
interface ImportMetaEnv {
  readonly VITE_API_URL?: string
  readonly VITE_VWORLD_KEY: string
  readonly VITE_VWORLD_DOMAIN?: string // V-WORLD 인증키에 등록한 도메인 (기본 jbnu-nonstop.vercel.app)
  readonly VITE_CAMERA_ID?: string // 실시간 카메라(VDO.Ninja) 영상 이름. 비우면 카메라 칸이 안 나옴
  readonly VITE_CAMERA_FIELD_ID?: string // 카메라를 보여줄 논 번호 (주소 /fields/번호)
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
