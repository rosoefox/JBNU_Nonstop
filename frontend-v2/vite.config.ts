import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // 5173: Render 백엔드 CORS가 허용하는 로컬 포트. 이미 쓰고 있으면 다른 번호로 넘어가지 않고 멈춤(데이터가 막히는 걸 바로 알 수 있게)
  server: { port: 5173, strictPort: true },
})
