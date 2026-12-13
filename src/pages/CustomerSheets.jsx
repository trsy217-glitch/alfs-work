import { useEffect, useMemo, useState } from 'react'
import { SHEETS, SUMMARY, customerSheets, customerSummary, sheetCsv } from '../../shared/customerSheets.js'
import { CATEGORIES } from '../../shared/constants.js'
import { todayStr } from '../../shared/time.js'
import { callAgent, stockApi, watchActivity } from '../store.js'

/** 영업부 · 고객 시트 — ① TM 명단 ② 영업·예비샵 ③ 파트너샵 (구글 시트와 같은 표) */
export default function CustomerSheets({ ctx }) {
  const [k, setK] = useState('tm')
  const [cat, setCat] = useState('all')
  const [activity, setActivity] = useState(null)
  const [stock, setStock] = useState([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => watchActivity(setActivity, 5000), [])   // 1~5차 미팅·콜 결과를 다 보려고 기록을 넉넉히
  useEffect(() => stockApi.watch(setStock), [])
  const data = useMemo(() => customerSheets({ leads: ctx.data.leads, activity: activity || ctx.data.activity, stock, members: ctx.members }, todayStr()), [ctx.data.leads, activity, ctx.data.activity, stock, ctx.members])
  const summary = useMemo(() => customerSummary(ctx.data.leads), [ctx.data.leads])
  const sheet = k === 'sum' ? { ...SUMMARY, k: 'sum' } : SHEETS.find((s) => s.k === k)
  const all = k === 'sum' ? summary : data[k]
  // 줄 ↔ 고객 카드 (매장명 열로 찾음) · 업종(카테고리) 열
  const nameCol = k === 'tm' ? 1 : 0
  const catCol = k === 'tm' ? 4 : 1
  const cats = useMemo(() => [...new Set([...CATEGORIES, ...ctx.data.leads.map((l) => l.category).filter(Boolean)])].filter((c) => ctx.data.leads.some((l) => l.category === c)), [ctx.data.leads])
  const rows = all.filter((r) => (k === 'sum' || cat === 'all' || (cat === '미분류' ? !r[catCol] : r[catCol] === cat)) && (!q.trim() || r.join(' ').toLowerCase().includes(q.trim().toLowerCase())))
  const leadByName = useMemo(() => Object.fromEntries(ctx.data.leads.map((l) => [l.name, l.id])), [ctx.data.leads])
  const csv = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([sheetCsv(sheet.head, rows)], { type: 'text/csv;charset=utf-8' }))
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
      <p className="muted small">TM이 만든 명단이 영업(1~5차 미팅·예비샵)을 거쳐 파트너샵이 되기까지를 시트 3개로 보고, ⓪ 업종별 요약에서 카테고리별로 한눈에 봐요. 위의 업종 버튼으로 카테고리별로 골라 보고, 줄을 누르면 고객 카드가 열려요(요약 줄을 누르면 그 업종의 TM 명단으로).</p>
      {k !== 'sum' && (
        <div className="cs-cats" role="group" aria-label="업종(카테고리)">
          <button type="button" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>전체 <small>{data[k].length}</small></button>
          {cats.map((c) => { const n = data[k].filter((r) => r[catCol] === c).length; return n ? <button type="button" key={c} aria-pressed={cat === c} onClick={() => setCat(c)}>{c} <small>{n}</small></button> : null })}
          {data[k].some((r) => !r[catCol]) && <button type="button" aria-pressed={cat === '미분류'} onClick={() => setCat('미분류')}>미분류 <small>{data[k].filter((r) => !r[catCol]).length}</small></button>}
        </div>
      )}
      <div className="cs-wrap">
        <table className="cs-table">
          <thead><tr><th className="n">#</th>{sheet.head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.length ? rows.map((r, i) => (
              <tr key={i} className={k === 'sum' && r[0] === '합계' ? 'cs-sum' : ''} onClick={() => (k === 'sum' ? r[0] !== '합계' && (setCat(r[0]), setK('tm')) : leadByName[r[nameCol]] && ctx.openLead(leadByName[r[nameCol]]))}>
                <td className="n">{i + 1}</td>{r.map((c, j) => <td key={j} className={j === nameCol ? 'nm' : ''}>{c === 'O' ? <b className="o">O</b> : String(c)}</td>)}
              </tr>
            )) : <tr><td colSpan={sheet.head.length + 1} className="muted">해당하는 고객이 없어요</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="cs-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={k === 'sum'} onClick={() => setK('sum')}>⓪ 업종별 요약</button>
        {SHEETS.map((s) => <button type="button" role="tab" key={s.k} aria-selected={k === s.k} onClick={() => setK(s.k)}>{s.n} <small>{data[s.k].length}</small></button>)}
      </div>
    </div>
  )
}
