import { useEffect, type ReactNode } from 'react'
import { MapContainer, useMap } from 'react-leaflet'
import type { LatLngBoundsExpression } from 'leaflet'
import BaseTileLayer from './BaseTileLayer'

function FitBounds({ bounds }: { bounds: LatLngBoundsExpression | null }) {
  const map = useMap()
  const key = JSON.stringify(bounds)
  useEffect(() => {
    const target = JSON.parse(key) as LatLngBoundsExpression | null
    if (target) map.fitBounds(target, { padding: [40, 40], maxZoom: 17 })
  }, [key, map])
  return null
}

export default function SatelliteMap({ bounds, children }: {
  bounds: LatLngBoundsExpression | null
  children: ReactNode
}) {
  return (
    <MapContainer center={[35.8468, 127.1294]} zoom={15} className="h-full w-full" zoomControl={false}>
      {/* V-WORLD 위성 (키가 없거나 응답이 없으면 Esri 위성) */}
      <BaseTileLayer satellite />
      <FitBounds bounds={bounds} />
      {children}
    </MapContainer>
  )
}
