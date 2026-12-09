// 배경지도 타일: V-WORLD를 먼저 쓰고, V-WORLD가 응답하지 않으면(장애·점검) 대체 지도로 바꿈
// 일반 지도 → OpenStreetMap, 위성 → Esri World Imagery (둘 다 출처 표시 필요)
import { useRef, useState } from 'react'
import { TileLayer } from 'react-leaflet'

const VWORLD_KEY = import.meta.env.VITE_VWORLD_KEY

const LAYERS = {
  base: {
    vworld: { url: `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/Base/{z}/{y}/{x}.png`, attribution: '© 브이월드' },
    fallback: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap contributors' },
  },
  satellite: {
    vworld: { url: `https://api.vworld.kr/req/wmts/1.0.0/${VWORLD_KEY}/Satellite/{z}/{y}/{x}.jpeg`, attribution: '© 브이월드' },
    fallback: {
      url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: '© Esri, Maxar, Earthstar Geographics',
    },
  },
} as const

// 한 번 V-WORLD 장애로 판단하면, 페이지를 새로 열 때까지 다른 지도도 바로 대체 지도로 보여 줌
let vworldDown = !VWORLD_KEY
// 타일이 하나도 안 오고 이만큼 실패하면 장애로 봄 (지도 한 화면에 타일이 보통 10장 넘게 필요함)
const FAIL_LIMIT = 4

export default function BaseTileLayer({ satellite = false }: { satellite?: boolean }) {
  const [down, setDown] = useState(vworldDown)
  const stats = useRef({ loaded: 0, failed: 0 }).current // 화면을 다시 그리지 않고 세기만 함
  const layer = LAYERS[satellite ? 'satellite' : 'base'][down ? 'fallback' : 'vworld']

  return (
    <>
      <TileLayer
        key={`${satellite}-${down}`}
        url={layer.url}
        attribution={layer.attribution}
        maxZoom={19}
        eventHandlers={down ? undefined : {
          tileload: () => { stats.loaded += 1 },
          tileerror: () => {
            stats.failed += 1
            if (stats.loaded === 0 && stats.failed >= FAIL_LIMIT) {
              vworldDown = true
              setDown(true)
            }
          },
        }}
      />
      {down && VWORLD_KEY && (
        <p className="pointer-events-none absolute bottom-6 left-2 z-[1000] rounded bg-white/90 px-2 py-0.5 text-[11px] text-soil-600 shadow">
          V-WORLD 응답 없음 · 대체 지도 표시 중
        </p>
      )}
    </>
  )
}
