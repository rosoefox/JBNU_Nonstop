import type { Alert, AwdSummary, Field, FieldMrv, Node, NodeStats, Period, SensorLog } from './types'
import type { DataScope } from './dataScope'

import { fetchParcel, type Parcel } from './vworld'

const API_URL = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  })
  if (!res.ok) {
    let detail = res.statusText
    try {
      const body = await res.json()
      detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)
    } catch {
      // 응답 본문이 JSON이 아니면 상태 문구 그대로 사용
    }
    throw new ApiError(res.status, detail)
  }
  return res.json()
}

// GS 모니터링 보고서 원본 양식(.docx)에 값을 채워서 내려받기 (서버가 다시 계산해서 채움)
export async function downloadGsDocx(fieldId: number, body: Record<string, unknown>) {
  const res = await fetch(`${API_URL}/fields/${fieldId}/mrv/gs-docx`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!res.ok) {
    let detail = res.statusText
    try { detail = (await res.json()).detail ?? detail } catch { /* JSON이 아니면 상태 문구 */ }
    throw new ApiError(res.status, String(detail))
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'GS_Monitoring_Report.docx'
  const url = URL.createObjectURL(await res.blob())
  const a = Object.assign(document.createElement('a'), { href: url, download: name })
  a.click()
  URL.revokeObjectURL(url)
}

export interface FieldCreate {
  field_name: string
  location_desc: string | null
  latitude: number
  longitude: number
  area_ha: number | null
}

export interface FieldUpdate {
  field_name?: string
  location_desc?: string | null
  area_ha?: number | null
}

export interface NodeCreate {
  field_id: number
  node_name: string
  dev_eui: string
  latitude: number
  longitude: number
  location_desc: string | null
  has_pump: boolean
}

export interface NodeUpdate {
  node_name?: string
  location_desc?: string | null
  has_pump?: boolean
  is_active?: boolean
}

export const getFields = (scope: DataScope = 'all') => request<Field[]>(`/fields?data=${scope}`)

export interface SatelliteObservation {
  date: string
  timestamp: string
  scene_id: string
  VV_median: number | null
  VH_median: number | null
  valid_pixel_count: number | null
  status: 'flooded' | 'uncertain' | 'drained'
  status_ko: string
}

export interface SatelliteSelection {
  geometry: GeoJSON.Polygon
  start: string
  end: string
}

export const analyzeSatellite = (body: SatelliteSelection) =>
  request<{ observations: SatelliteObservation[]; chart_url: string | null; algorithm_version: string }>('/satellite/analyze', {
    method: 'POST', body: JSON.stringify(body),
  })

export const getSatelliteScene = (body: SatelliteSelection & { scene_id: string }) =>
  request<{ tile_url: string; scene_id: string }>('/satellite/scene', {
    method: 'POST', body: JSON.stringify(body),
  })

export const createField = (body: FieldCreate) =>
  request<Field>('/fields', { method: 'POST', body: JSON.stringify(body) })

export const updateField = (fieldId: number, body: FieldUpdate) =>
  request<Field>(`/fields/${fieldId}`, { method: 'PATCH', body: JSON.stringify(body) })

// 실험 모드: 알림 판정 시간을 줄여 짧은 실험에서 확인 (서버 settings.py)
export interface AlertRules {
  experiment_mode: boolean
  sustained_minutes: number
  comm_lost_minutes: number
  expected_uplink_minutes: number
  sustained_label: string
}

export const getExperimentMode = () => request<AlertRules>('/settings/experiment-mode')

export const setExperimentMode = (enabled: boolean) =>
  request<AlertRules>('/settings/experiment-mode', { method: 'PUT', body: JSON.stringify({ enabled }) })

// 브라우저가 V-WORLD에서 받은 필지 경계를 논에 저장 (vworld.ts fetchParcel 참고)
export const saveParcel = (fieldId: number, parcel: Parcel) =>
  request<Field>(`/fields/${fieldId}/parcel`, { method: 'PUT', body: JSON.stringify(parcel) })

// 논 좌표로 필지를 찾아서 저장까지
export const loadParcel = async (field: Pick<Field, 'id' | 'latitude' | 'longitude'>) =>
  saveParcel(field.id, await fetchParcel(field.latitude, field.longitude))

export const getNodes = (scope: DataScope = 'all') => request<Node[]>(`/nodes?data=${scope}`)

export const createNode = (body: NodeCreate) =>
  request<Node>('/nodes', { method: 'POST', body: JSON.stringify(body) })

export const updateNode = (nodeId: number, body: NodeUpdate) =>
  request<Node>(`/nodes/${nodeId}`, { method: 'PATCH', body: JSON.stringify(body) })

// scope: 실험 데이터 포함 여부 (lib/dataScope.ts)
export const getLatestLogs = (scope: DataScope = 'all') => request<SensorLog[]>(`/nodes/latest?data=${scope}`)

export const getNodeLogs = (nodeId: number, period: Period, scope: DataScope = 'all') =>
  request<SensorLog[]>(`/nodes/${nodeId}/logs?period=${period}&data=${scope}`)

export const getNodeStats = (nodeId: number, scope: DataScope = 'all') => request<NodeStats>(`/nodes/${nodeId}/stats?data=${scope}`)

export const getNodeAwd = (nodeId: number, period: Period, scope: DataScope = 'all') =>
  request<AwdSummary>(`/nodes/${nodeId}/awd?period=${period}&data=${scope}`)

export const getAlerts = (fieldId?: number | null, scope: DataScope = 'all') =>
  request<Alert[]>(`/alerts?data=${scope}${fieldId ? `&field_id=${fieldId}` : ''}`)

export const resolveAlert = (alertId: number, note?: string) =>
  request<Alert>(`/alerts/${alertId}/resolve`, { method: 'PATCH', body: JSON.stringify({ note: note ?? null }) })

// start, end: 'YYYY-MM-DD' (한국 날짜, 시작·종료일 포함). 감축량 계산은 서버에서 함
// 보고서는 기본으로 실제 데이터만 (실험 모드 데이터 제외)
export const getFieldMrv = (fieldId: number, start: string, end: string, sfP: number, sfO: number, scope: DataScope = 'real') =>
  request<FieldMrv>(`/fields/${fieldId}/mrv?start=${start}&end=${end}&sf_p=${sfP}&sf_o=${sfO}&data=${scope}`)
