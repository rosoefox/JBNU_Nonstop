// 실시간 카메라: 현장 폰이 VDO.Ninja(WebRTC)로 보내는 영상을 보여줌
// 환경변수 VITE_CAMERA_ID(영상 이름)와 VITE_CAMERA_FIELD_ID(논 번호)를 둘 다 넣은 논에서만 나옴
// 주의: VITE_ 값은 웹 코드에 그대로 들어가서, 사이트에 들어온 사람은 누구나 영상을 볼 수 있음
import clsx from 'clsx'
import { useState } from 'react'
import { Play, Square } from 'lucide-react'
import { button } from '../lib/classes'
import { Card, CardHeader } from './ui'

const CAMERA_ID = import.meta.env.VITE_CAMERA_ID?.trim()
const CAMERA_FIELD_ID = Number(import.meta.env.VITE_CAMERA_FIELD_ID)

// 이 논에 카메라가 연결돼 있는지 (화면 배치를 정할 때 씀)
export const hasCamera = (fieldId: number) => !!CAMERA_ID && fieldId === CAMERA_FIELD_ID

export default function LiveCamera({ fieldId, className }: { fieldId: number; className?: string }) {
  // 페이지를 열면 바로 재생. 끄기를 누르면 연결을 끊어 폰의 데이터·배터리를 아낌
  const [on, setOn] = useState(true)
  if (!hasCamera(fieldId)) return null

  return (
    <Card className={clsx('flex flex-col overflow-hidden', className)}>
      <CardHeader title="실시간 카메라" aside={
        <button type="button" onClick={() => setOn(!on)} className={button('ghost', 'px-2 py-1 text-xs')}>
          {on ? <><Square className="size-3.5" /> 끄기</> : <><Play className="size-3.5" /> 켜기</>}
        </button>
      } />
      <div className="min-h-0 flex-1 px-4 pb-4">
        <div className="size-full overflow-hidden rounded-lg bg-soil-100">
          {on ? (
            <iframe
              title="현장 실시간 카메라"
              src={`https://vdo.ninja/?view=${encodeURIComponent(CAMERA_ID!)}&cleanoutput&noaudio`}
              allow="autoplay; fullscreen"
              className="size-full border-0"
            />
          ) : (
            <p className="flex size-full items-center justify-center text-sm text-soil-500">카메라를 껐어요</p>
          )}
        </div>
      </div>
    </Card>
  )
}
