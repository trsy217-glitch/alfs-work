import { useEffect, useMemo, useState } from 'react'
import { SHEETS, customerSheets, sheetCsv } from '../../shared/customerSheets.js'
import { todayStr } from '../../shared/time.js'
import { callAgent, stockApi, watchActivity } from '../store.js'

/** 영업부 · 고객 시트 — ① TM 명단 ② 영업·예비샵 ③ 파트너샵 (구글 시트와 같은 표) */
export default function CustomerSheets({ ctx }) {
  const [k, setK] = useState('tm')
  const [activity, setActivity] = useState(null)
  const [stock, setStock] = useState([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => watchActivity(setActivity, 5000), [])   // 1~5차 미팅·콜 결과를 다 보려고 기록을 넉넉히
  useEffect(() => stockApi.watch(setStock), [])
  const data = useMemo(() => customerSheets({ leads: ctx.data.leads, activity: activity || ctx.data.activity, stock, members: ctx.members }, todayStr()), [ctx.data.leads, activity, ctx.data.activity, stock, ctx.members])
  const sheet = SHEETS.find((s) => s.k === k)
  // 줄 ↔ 고객 카드 (매장명 열로 찾음: TM·영업은 2번째·1번째 열)
  const nameCol = k === 'tm' ? 1 : 0
  const rows = data[k].filter((r) => !q.trim() || r.join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const leadByName = useMemo(() => Object.fromEntries(ctx.data.leads.map((l) => [l.name, l.id])), [ctx.data.leads])
  const csv = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([sheetCsv(sheet.head, data[k])], { type: 'text/csv;charset=utf-8' }))
    a.download = `알프스_${sheet.tab}_${todayStr()}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const send = async () => {
    setBusy(true); const r = await callAgent('customerSheet'); setBusy(false)
    ctx.say(r.offline ? r.reason : r.ok ? `구글 시트로 보냈어요 · TM ${r.counts.tm} · 영업 ${r.counts.sales} · 파트너샵 ${r.counts.partner}` : r.reason || r.error || '보내지 못했어요')
  }
  return (
    <div className="stack">
      <div className="page-h"><h1 className="h">고객 시트</h1>
        <span className="cs-acts">
          <input className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="찾기 (매장명·연락처·담당)" aria-label="찾기" />
          <button type="button" className="btn-ghost sm" onClick={csv}>CSV</button>
          {(ctx.isAdmin || ctx.me.role === 'lead') && <button type="button" className="btn-ghost sm" disabled={busy} onClick={send}>{busy ? '보내는 중…' : '구글 시트로 보내기'}</button>}
        </span>
      </div>
      <p className="muted small">TM이 만든 명단이 영업(1~5차 미팅·예비샵)을 거쳐 파트너샵이 되기까지를 시트 3개로 봐요. 줄을 누르면 고객 카드가 열리고, 고친 내용은 여기와 구글 시트(매일 밤)에 함께 반영돼요.</p>
      <div className="cs-wrap">
        <table className="cs-table">
          <thead><tr><th className="n">#</th>{sheet.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.length ? rows.map((r, i) => (
              <tr key={i} onClick={() => leadByName[r[nameCol]] && ctx.openLead(leadByName[r[nameCol]])}>
                <td className="n">{i + 1}</td>{r.map((c, j) => <td key={j} className={j === nameCol ? 'nm' : ''}>{c === 'O' ? <b className="o">O</b> : String(c)}</td>)}
              </tr>
            )) : <tr><td colSpan={sheet.head.length + 1} className="muted">해당하는 고객이 없어요</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="cs-tabs" role="tablist">
        {SHEETS.map((s) => <button type="button" role="tab" key={s.k} aria-selected={k === s.k} onClick={() => setK(s.k)}>{s.n} <small>{data[s.k].length}</small></button>)}
      </div>
    </div>
  )
}
