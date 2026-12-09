// Gold Standard Monitoring Report 양식(v2.0) 순서대로 보여주는 보고서 문서
import { Download, FileText } from 'lucide-react'
import { useState } from 'react'
import { downloadGsDocx } from '../../lib/api'
import { DRAIN_TOLERANCE_CM, DRY_LEVEL_CM, DRY_STATE_CM, REARM_LEVEL_CM, STALE_MINUTES, SUSTAINED_HOURS, WATER_REGIMES } from '../../lib/domain'

// 측정 간격(분) → "10분" / 1분 미만은 "10초"
const intervalText = (min: number) => (min < 1 ? `${Math.round(min * 60)}초` : `${min}분`)
import { Formula, Grid, KeyValue, Section, Sub } from './parts'
import { ddmmyyyy, fmt, kstStamp, toDms, type GsReport } from './shared'

export default function ReportDocument({ report }: { report: GsReport }) {
  const { mrv } = report
  const f = mrv.factors
  const c = mrv.calculation
  const ind = mrv.indicators
  const regime = WATER_REGIMES[mrv.water_regime]
  const unc = Math.round(f.uncertainty * 100)
  const period = `${ddmmyyyy(report.season_start)} ~ ${ddmmyyyy(report.season_end)}`
  const title = report.project_title.trim() || `AWD 논 물관리 메탄 감축 사업 (${report.field_name})`
  const operator = `${report.operator}${report.manager.trim() ? ` (담당: ${report.manager.trim()})` : ''}`
  const drains = mrv.drain_events.length
  const experiment = mrv.data_scope === 'experiment'

  // GS 원본 양식(.docx): 서버가 같은 입력으로 다시 계산해서 원본 양식 칸에 채움 (영어, 제출용 초안)
  const [docxState, setDocxState] = useState<'idle' | 'loading' | string>('idle')
  const saveDocx = async () => {
    setDocxState('loading')
    try {
      await downloadGsDocx(report.field_id, {
        start: report.season_start, end: report.season_end, sf_p: f.sf_p, sf_o: f.sf_o, data: mrv.data_scope ?? 'real',
        operator: report.operator, manager: report.manager, project_title: report.project_title, region: report.region,
        period_no: report.period_no, version: report.version, memo: report.memo,
        organic_type: report.organic_type, organic_amount: report.organic_amount, preseason: report.preseason,
      })
      setDocxState('idle')
    } catch (e) {
      setDocxState(e instanceof Error ? e.message : '내려받지 못했어요')
    }
  }

  // 요약 PDF 저장: 브라우저 인쇄 창에서 'PDF로 저장'. 파일 이름은 GS 양식 규칙(…_MR_MP기간_날짜_VER_버전)을 따름
  const savePdf = () => {
    const before = document.title
    const today = ddmmyyyy(kstStamp(new Date().toISOString())).replaceAll('/', '')
    document.title = `Nonstop_MR_MP${report.period_no}_${today}_VER_${report.version || '1.0'}`
    window.addEventListener('afterprint', () => { document.title = before }, { once: true })
    window.print()
  }

  const kpis = [
    { label: '모니터링 기간', value: `${mrv.season_days}일`, sub: period },
    { label: '낙수 (AWD 사이클)', value: `${drains}회`, sub: `${DRY_LEVEL_CM}cm 도달 기준 (오차 ${DRAIN_TOLERANCE_CM}cm 허용)` },
    { label: '물관리 구분', value: regime.label, sub: `SF_w = ${f.sf_w}` },
    { label: '순 감축량 (GS VERs)', value: `${fmt(c.net_tco2e, 3)}`, unit: 'tCO2e', sub: `불확도 ${unc}% 차감 후` },
  ]

  return (
    <article className="mrv-report grid gap-5">
      {/* 표지 */}
      <header className="overflow-hidden rounded-xl bg-sprout-800 text-sprout-100">
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-6">
          <div className="min-w-0">
            <p className="font-mono text-xs tracking-wider text-sprout-300">MRV 요약 보고서 · 제{report.period_no}차 모니터링 기간</p>
            <h2 className="mt-2 font-display text-2xl font-bold text-white">{title}</h2>
            <p className="mt-2 text-sm text-sprout-200">{period} ({mrv.season_days}일) · {report.field_name}</p>
            <p className="mt-3 inline-block rounded-md bg-sprout-700 px-2.5 py-1 text-xs font-semibold text-sprout-200">
              Gold Standard for the Global Goals · Monitoring Report 양식(v2.0) 기준
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap justify-end gap-2 print:hidden">
              <button type="button" onClick={saveDocx} disabled={docxState === 'loading'} title="GS 원본 양식(v2.0)에 값을 채운 Word 파일 (영어, 제출용 초안)" className="inline-flex items-center gap-1.5 rounded-lg bg-sprout-300 px-3 py-2 text-xs font-semibold text-sprout-900 hover:bg-sprout-200 disabled:opacity-60">
                <FileText className="size-3.5" /> {docxState === 'loading' ? '만드는 중...' : 'GS 양식 (.docx)'}
              </button>
              <button type="button" onClick={savePdf} title="이 화면의 요약 보고서를 PDF로 (내부 검토용)" className="inline-flex items-center gap-1.5 rounded-lg border border-sprout-300 px-3 py-2 text-xs font-semibold text-sprout-200 hover:bg-sprout-700">
                <Download className="size-3.5" /> 요약 PDF
              </button>
            </div>
            {docxState !== 'idle' && docxState !== 'loading' && (
              <span className="text-[11px] text-clay-200 print:hidden">{docxState}</span>
            )}
            {experiment && (
              <span className="rounded-md border border-mustard-200 bg-mustard-100 px-2 py-0.5 text-[11px] font-bold text-mustard-600">실험(예시) 데이터</span>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 bg-sprout-900/40 md:grid-cols-4">
          {kpis.map((k) => (
            <div key={k.label} className="border-t border-sprout-700 px-6 py-4 md:border-l md:first:border-l-0">
              <p className="text-xs text-sprout-300">{k.label}</p>
              <p className="mt-1 font-display text-2xl font-bold text-sprout-200 tabular-nums">
                {k.value}{k.unit && <span className="ml-1 font-sans text-xs font-medium text-sprout-300">{k.unit}</span>}
              </p>
              <p className="mt-1 text-[11px] text-sprout-300/80">{k.sub}</p>
            </div>
          ))}
        </div>
      </header>

      <Section code="KEY" title="핵심 사업 정보" en="Key Project Information">
        <KeyValue rows={[
          ['사업명', title],
          ['모니터링 보고서 버전', report.version || '-'],
          ['보고서 작성일', ddmmyyyy(kstStamp(report.generated_at))],
          ['모니터링 기간', `제${report.period_no}차 · ${period} (시작일·종료일 포함, ${mrv.season_days}일)`],
          ['사업자', operator],
          ['대상국', '대한민국 (Republic of Korea)'],
          ['사업 규모·유형', 'Micro scale · Small-holder activity · Emission reductions'],
          ['적용 활동 요건 / 상품 요건', 'Agriculture · GHG Emissions Reduction & Sequestration'],
          ['적용 방법론', '벼 재배 물관리 개선(AWD)에 의한 메탄 감축 방법론 · 방법 3 IPCC 기본값 간이법'],
        ]} />
        <div className="grid gap-4 lg:grid-cols-2">
          <Sub code="Table 1." title="지속가능발전 기여">
            <Grid minWidth={380} headers={['SDG', '영향', '달성량', '단위']}
              rows={[['SDG 13 기후 행동', 'Emission reductions', fmt(c.net_tco2e, 3), 'tCO2e (GS VERs)']]} />
          </Sub>
          <Sub code="Table 2." title="상품 빈티지">
            <Grid minWidth={380} headers={['상품', '달성량', '시작일', '종료일']}
              rows={[['GS VERs', `${fmt(c.net_tco2e, 3)} tCO2e`, ddmmyyyy(report.season_start), ddmmyyyy(report.season_end)]]} />
          </Sub>
        </div>
      </Section>

      <Section code="A" title="사업 설명" en="Description of Project">
        <Sub code="A.1" title="사업 개요">
          <p className="max-w-[72ch] text-sm leading-7 text-soil-700">
            논에 수위 센서를 설치해 물 높이를 연속 측정하고, 수위가 {DRY_LEVEL_CM}cm까지 내려가면 다시 물을 대는
            AWD(Alternate Wetting and Drying, 물 걸러대기) 방식으로 물을 관리합니다. 상시담수 대비 줄어든 메탄(CH4) 배출량을
            Gold Standard 방법론의 IPCC 기본값 간이법으로 산정합니다.
          </p>
        </Sub>
        <div className="grid gap-4 lg:grid-cols-2">
          <Sub code="A.2" title="사업 위치">
            <KeyValue rows={[
              ['대상국 / 광역', `대한민국 / ${report.region.trim() || '-'}`],
              ['시·군·구', report.location_desc || '-'],
              ['지번 주소', report.jibun_addr ?? '필지 경계 미등록'],
              ['PNU', report.pnu ?? '-'],
              ['좌표 (DMS)', `${toDms(report.latitude, 'N', 'S')}, ${toDms(report.longitude, 'E', 'W')}`],
              ['사업 면적', `${fmt(mrv.area_ha)} ha`],
            ]} />
          </Sub>
          <Sub code="A.3" title="적용 방법론 참조">
            <KeyValue rows={[
              ['방법론', 'Gold Standard 벼 재배 물관리 개선(AWD) 메탄 감축'],
              ['산정 방법', '방법 3 IPCC 기본값 간이법'],
              ['참조 지침', 'IPCC 2019 Refinement Vol.4 Ch.5.5'],
            ]} />
          </Sub>
        </div>
      </Section>

      <Section code="B" title="사업 이행" en="Implementation of Project">
        <Sub code="B.1" title="이행 내용">
          <p className="text-sm leading-7 text-soil-700">
            {ddmmyyyy(report.season_start)} 이앙과 함께 모니터링 센서({mrv.node_names.join(', ') || '-'})를 운영했고, 재배기간 동안 낙수 {drains}회를 실시했습니다.
          </p>
          {report.memo.trim() && <p className="mt-2 rounded-lg bg-soil-100 px-3 py-2 text-sm whitespace-pre-wrap text-soil-700">{report.memo.trim()}</p>}
        </Sub>
      </Section>

      <Section code="C" title="모니터링 체계" en="Description of Monitoring System">
        <Formula>수위 센서 → STM32 보드 → LoRaWAN → 게이트웨이 → 서버(FastAPI) → DB(PostgreSQL/PostGIS) → 웹</Formula>
        <KeyValue rows={[
          ['측정 항목', '논 내부 수위 (cm, 지표면 기준)'],
          ['측정 주기', mrv.interval_min ? `약 ${intervalText(mrv.interval_min)} (측정 간격 중앙값)` : '-'],
          ['데이터 저장', '측정값마다 시각·센서·원본 메시지를 DB에 저장'],
          ['데이터 표준', 'OGC SensorThings API v1.1 (/v1.1), 위치는 OGC Simple Features (WGS84)'],
          ['이상 감지', `${STALE_MINUTES}분 무수신 시 통신 끊김, 기준 이탈 ${SUSTAINED_HOURS}시간 지속 시 수위 알림`],
          ['책임자', operator],
        ]} />
      </Section>

      <Section code="D" title="데이터 및 파라미터" en="Data and Parameters">
        <Sub code="D.1" title="고정 파라미터 (Fixed ex ante)">
          <Grid minWidth={720} left={[1]} headers={['파라미터', '설명', '단위', '사용 식', '값', '출처']} rows={[
            ['EF_c', '기본 배출계수 (한국)', 'kgCH4/ha/day', 'E.1, E.2', f.ef_c, 'IPCC 2019'],
            ['SF_w', '물관리 보정계수', '-', 'E.1, E.2', '1.0 / 0.71 / 0.55', 'IPCC 2019'],
            ['SF_p', `작기 전 물관리 (${report.preseason})`, '-', 'E.1, E.2', f.sf_p, 'IPCC 2019 · 사업자 입력'],
            ['SF_o', `유기물 투입 (${report.organic_type}${report.organic_amount > 0 ? `, ${report.organic_amount} t/ha` : ''})`, '-', 'E.1, E.2', f.sf_o, 'IPCC 2019 · 사업자 입력'],
            ['GWP', '메탄 지구온난화지수', 'tCO2e/tCH4', 'E.1, E.2', f.gwp_ch4, 'IPCC AR5'],
            ['UNC', '불확도 차감', '%', 'E.4', unc, 'GS 방법론'],
          ]} />
        </Sub>
        <Sub code="D.2" title="모니터링 파라미터 (Monitored)">
          <Grid minWidth={820} left={[1, 4, 6]} headers={['파라미터', '설명', '단위', '값', '측정 방법', '주기', 'QA/QC']} rows={[
            ['A', '사업 면적', 'ha', fmt(mrv.area_ha), '논 등록 정보', '기간당 1회', '필지 정보와 대조'],
            ['t', '재배 일수', 'day', mrv.season_days, '이앙일·수확일 기록', '기간당 1회', '영농 기록과 대조'],
            ['WL', '논 내부 수위', 'cm', `${mrv.sample_count.toLocaleString('en-US')}건`, '수위 센서 연속 측정', mrv.interval_min ? intervalText(mrv.interval_min) : '-', '결측·통신 끊김 알림, 원본 보관'],
            ['N_drain', '낙수 횟수 → SF_w', '회', `${drains}회 (${regime.label})`, `${DRY_LEVEL_CM}cm 도달 시 1회 (센서 오차 ${DRAIN_TOLERANCE_CM}cm 허용, 순간 튄 값 제외)`, '연속', `+${REARM_LEVEL_CM}cm 이상으로 다시 채워지기 전 중복 집계 안 함`],
          ]} />
        </Sub>
        <Sub code="D.2" title="낙수 사건 기록 (N_drain 증빙)">
          <Grid minWidth={520} headers={['회차', `${DRY_LEVEL_CM}cm 도달`, '최저 수위', '재관개']} rows={mrv.drain_events.map((e) => [
            `${e.no}회`, `${ddmmyyyy(e.dry_at)} ${e.dry_at.slice(11)}`,
            <span key="min" className="font-semibold text-clay-600">{e.min_level_cm} cm</span>,
            e.reflood_at ? `${ddmmyyyy(e.reflood_at)} ${e.reflood_at.slice(11)}` : '-',
          ])} />
        </Sub>
        <Sub code="D.2" title="AWD 물관리 지표">
          <Grid minWidth={720} left={[3]} headers={['지표', '값', '단위', '산정 방법']} rows={[
            ['담수 일수', ind.flooded_days, 'day', '수위 0cm 이상인 시간 합계'],
            ['습윤 일수', ind.wet_days, 'day', `수위 ${DRY_STATE_CM} ~ 0cm인 시간 합계`],
            ['건조 일수', ind.dry_days, 'day', `수위 ${DRY_STATE_CM}cm 이하인 시간 합계 (${DRY_LEVEL_CM}cm, 센서 오차 ${DRAIN_TOLERANCE_CM}cm 허용)`],
            ['준수율', ind.compliance_rate === null ? '-' : `${ind.compliance_rate} (${ind.compliant_events}/${ind.judged_events})`, '%', `${DRY_LEVEL_CM}cm 도달 후 ${ind.compliance_hours}시간 안에 재관개를 시작한 비율 (최저 수위에서 다시 오르기 시작한 시각 기준)`],
            ['데이터 수집 가동률', ind.uptime_rate ?? '-', '%', `측정 기간을 ${ind.expected_uplink_minutes}분 칸으로 나눠 데이터가 1건 이상 들어온 칸의 비율 (목표 90%)`],
          ]} />
        </Sub>
      </Section>

      <Section code="E" title="감축량 산정" en="Calculation of Emission Reduction">
        <div className="grid gap-4 lg:grid-cols-2">
          <Sub code="E.1" title="기준 배출량 (상시담수)">
            <Formula>
              EF_BL = {f.ef_c} × 1.0 × {f.sf_p} × {f.sf_o} = <b>{fmt(c.ef_bl, 4)}</b> kgCH4/ha/day<br />
              BE = {fmt(c.ef_bl, 4)} × {mrv.area_ha} × {mrv.season_days} × 10⁻³ × {f.gwp_ch4} = <b>{fmt(c.baseline_tco2e, 3)}</b> tCO2e
            </Formula>
          </Sub>
          <Sub code="E.2" title={`사업 배출량 (${regime.label})`}>
            <Formula>
              EF_P = {f.ef_c} × {f.sf_w} × {f.sf_p} × {f.sf_o} = <b>{fmt(c.ef_p, 4)}</b> kgCH4/ha/day<br />
              PE = {fmt(c.ef_p, 4)} × {mrv.area_ha} × {mrv.season_days} × 10⁻³ × {f.gwp_ch4} = <b>{fmt(c.project_tco2e, 3)}</b> tCO2e
            </Formula>
          </Sub>
        </div>
        <Sub code="E.3" title="누출 배출량"><Formula>LE = 0 tCO2e (방법론 3.7.1: 사업 경계 밖 영향은 무시 가능)</Formula></Sub>
        <Sub code="E.4" title="순 감축량">
          <Grid minWidth={600} headers={['SDG', '기준 배출', '사업 배출', '누출', '순 감축 (tCO2e)']}
            rows={[['13 · Emission reductions', fmt(c.baseline_tco2e, 3), fmt(c.project_tco2e, 3), '0.000', <b key="net" className="text-sprout-700">{fmt(c.net_tco2e, 3)}</b>]]} />
          <p className="mt-2 text-xs text-soil-500">
            순 감축 = (BE − PE) × (1 − {f.uncertainty}) = ({fmt(c.baseline_tco2e, 3)} − {fmt(c.project_tco2e, 3)}) × {1 - f.uncertainty} = {fmt(c.net_tco2e, 3)} tCO2e
          </p>
        </Sub>
      </Section>

      {/* GS에 정식 등록해야 채울 수 있는 칸은 본문에서 빼고 여기 한곳에 모음 */}
      <section className="rounded-xl border border-lavender-200 bg-lavender-100/40 p-5">
        <h2 className="font-display text-lg font-bold">GS 정식 등록 시 추가되는 항목</h2>
        <p className="mt-1 text-sm text-soil-600">
          아래 항목은 Gold Standard에 사업을 등록하고 검증기관 심사를 받아야 정해지는 값이라, 이 보고서에서는 비워 둡니다.
        </p>
        <Grid minWidth={560} left={[0, 1]} headers={['양식 위치', '항목', '정해지는 때']} rows={[
          ['KEY', 'GS 사업 ID · PDD 버전 / 설계 인증일', 'GS 등록 승인 시'],
          ['KEY 표 3', '버퍼 기여 (예비로 떼어 두는 배출권)', 'GS 규정에 따라 발행 시'],
          ['A.4', '인증 기간 (시작·종료일, 갱신 주기)', 'GS 등록 시'],
          ['B.1.1 · B.2', '후속 조치 요청 · 설계 변경', '검증기관 심사 후'],
          ['E.5 · E.6', 'PDD 예상 감축량과 실제 비교', '등록된 PDD가 있을 때'],
          ['F ~ L', '안전장치 · 젠더 · 이해관계자 의견 · 이익 공유 · 부수 효과 · 이중 발행 방지', '등록 사업 보고 시'],
        ]} />
        <p className="mt-3 text-xs text-soil-500">
          해당 없음: D.3 이전 기간 비교(1차 기간) · D.4 표본 계획(전체 연속 측정) · D.5·D.6 반전·흡수(감축 사업이라 흡수 없음)
        </p>
      </section>

      {/* 인쇄본 맨 끝: 언제 어떤 데이터로 만들었는지 */}
      <p className="hidden text-[10px] text-soil-500 print:block">
        Nonstop MRV 자동 생성 초안 · 작성 {ddmmyyyy(kstStamp(report.generated_at))} · 측정 {mrv.sample_count.toLocaleString('en-US')}건
        {experiment ? ' · 실험(예시) 데이터' : ''} · 제출 전 영어 번역 및 검증기관(VVB) 검증 필요
      </p>
    </article>
  )
}
