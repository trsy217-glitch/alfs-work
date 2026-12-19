import { useEffect, useMemo, useState } from 'react'
import { overview, periodRange, PERIODS } from '../../shared/dashboard.js'
import { todayStr } from '../../shared/time.js'
import { jobsApi, stockApi, watchTrends } from '../store.js'
import HandoffBoard from './Handoff.jsx'

const won = (n) => `${(n || 0).toLocaleString('ko-KR')}원`
const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
const ROLE_N = { admin: '대표', tm: 'TM', sales: '영업', lead: '영업팀장', manager: '파트너샵 관리' }

/** 대시보드 — 기간(어제·오늘·내일 / 지난주·이번주·다음주) · 영업부 전달 · 고객 흐름 · 팀 · 매출·매입·비용·결제 · 재고 · 트렌드 */
export default function Overview({ ctx }) {
  const [stock, setStock] = useState([])
  const [jobs, setJobs] = useState([])
  const [trend, setTrend] = useState(null)
  const [pk, setPk] = useState(() => { try { return localStorage.getItem('alfs_dash_period') || 'today' } catch { return 'today' } })
  useEffect(() => stockApi.watch(setStock), [])
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => watchTrends((r) => setTrend(r.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null), 3), [])
  const pick = (k) => { setPk(k); try { localStorage.setItem('alfs_dash_period', k) } catch { /* 기억 못 해도 그대로 */ } }
  const today = todayStr()
  const range = periodRange(pk, today)
  const pn = PERIODS.find((p) => p.k === pk)?.n || '오늘'
  const o = useMemo(() => overview({ ...ctx.data, stock, jobs }, today, Number(ctx.settings?.stockSafety) || 10, range), [ctx.data, stock, jobs, today, ctx.settings, range.from, range.to]) // eslint-disable-line react-hooks/exhaustive-deps
  const max = Math.max(1, ...o.flow.map((f) => f.n2))
  const people = ctx.isAdmin ? o.people : o.people.filter((p) => p.id === ctx.user.id)
  const go = (tab) => ctx.go(tab)
  const m = o.money

  return (
    <div className="ov">
      <div className="ov-head"><h1 className="h">대시보드</h1><span className="muted small">{range.from === range.to ? md(range.from) : `${md(range.from)} ~ ${md(range.to)}`} · 고객 {o.total}곳</span><button type="button" className="btn-ghost sm" onClick={() => ctx.addLead()}>+ 고객 추가</button></div>

      <div className="ov-period" role="tablist" aria-label="기간">
        <span>{PERIODS.slice(0, 3).map((p) => <button type="button" role="tab" key={p.k} aria-selected={pk === p.k} onClick={() => pick(p.k)}>{p.n}</button>)}</span>
        <span>{PERIODS.slice(3).map((p) => <button type="button" role="tab" key={p.k} aria-selected={pk === p.k} onClick={() => pick(p.k)}>{p.n}</button>)}</span>
      </div>

      <section className="ov-kpi">
        <Kpi n={o.kpi.calls} t={`${pn} 통화`} />
        <Kpi n={o.kpi.meetings} t={`${pn} 미팅`} />
        <Kpi n={o.kpi.newLeads} t={`${pn} 새 고객`} />
        <Kpi n={o.kpi.won} t={`${pn} 계약`} good />
        <Kpi n={o.kpi.late} t="밀린 일 (오늘 기준)" warn={o.kpi.late > 0} />
      </section>

      {ctx.isAdmin && (
        <section className="ov-money">
          <Money t="매출" v={m.sales} sub={`출고 ${m.salesN}건 · ${m.qty}병`} tone="in" onClick={() => go('stock')} />
          <Money t="매입" v={m.buy} sub={`입고 ${m.buyN}건`} tone="out" onClick={() => go('stock')} />
          <Money t="비용" v={m.cost} sub={`${m.costN}건${m.costWait ? ` · 승인 대기 ${won(m.costWait)}` : ''}`} tone="out" onClick={() => go('finance')} />
          <Money t="결제" v={m.paid} sub={`결제 완료 ${m.paidN}건 · 미결제 ${m.unpaidN}건 ${won(m.unpaid)}`} tone={m.unpaidN ? 'warn' : 'in'} onClick={() => go('stock')} />
        </section>
      )}

      <HandoffBoard ctx={ctx} />

      <section className="card ov-card">
        <h2 className="ov-h">고객 흐름 <small className="muted">지금 상태 · 누르면 그 화면으로</small></h2>
        <div className="ov-flow">
          {o.flow.map((f, i) => (
            <button type="button" key={f.k} className={`ov-step s-${f.k}`} onClick={() => go(f.tab)}>
              <b>{f.n2}</b><span>{f.n}</span>
              <i style={{ width: `${Math.max(6, (f.n2 / max) * 100)}%` }} />
              {i < o.flow.length - 1 && <em aria-hidden>→</em>}
            </button>
          ))}
        </div>
        <div className="ov-side">
          {o.side.map((f) => <button type="button" key={f.k} className={`ov-pill p-${f.k}`} onClick={() => go(f.tab)}>{f.n} {f.n2}</button>)}
          {o.stale > 0 && <span className="ov-pill p-stale">7일 넘게 멈춘 고객 {o.stale}</span>}
        </div>
      </section>

      <div className="ov-grid">
        <section className="card ov-card">
          <h2 className="ov-h">{ctx.isAdmin ? `팀 · ${pn}` : `나 · ${pn}`}</h2>
          <table className="ov-table">
            <thead><tr><th>이름</th><th>할 일</th><th>밀린 일</th><th>기록</th><th>맡은 업무</th></tr></thead>
            <tbody>{people.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b> <small className="muted">{ROLE_N[p.role] || ''}</small></td>
                <td>{p.todo}</td>
                <td className={p.late ? 'ov-warn' : ''}>{p.late}</td>
                <td>{p.did}</td>
                <td>{p.jobs}</td>
              </tr>
            ))}</tbody>
          </table>
        </section>

        <section className="card ov-card">
          <h2 className="ov-h">미네랄 재고 <small className="muted">지금</small></h2>
          {o.levels.length ? <ul className="ov-list">{o.levels.map((x) => <li key={x.item} className={x.low ? 'ov-warn' : ''}><span>{x.item}</span><b>{x.left}</b>{x.low && <small>안전재고 미만</small>}</li>)}</ul> : <p className="muted small">재고 기록이 없어요.</p>}
          {ctx.isAdmin && <ul className="ov-list ov-moneyline"><li className={m.receiveAll ? 'ov-warn' : ''}><span>받을 돈 (미결제 출고 전체)</span><b>{won(m.receiveAll)}</b></li></ul>}
          <button type="button" className="link small" onClick={() => go('stock')}>재고·정산 보기 →</button>
        </section>

        <section className="card ov-card">
          <h2 className="ov-h">오늘의 트렌드</h2>
          {trend?.keywords?.length ? <div className="ov-tags">{trend.keywords.slice(0, 8).map((k) => <span key={k.k} title={k.why}>#{k.k}</span>)}</div> : <p className="muted small">아직 오늘 트렌드가 없어요. (매일 아침 올라와요)</p>}
          {trend?.summary && <p className="small ov-sum">{trend.summary}</p>}
          <button type="button" className="link small" onClick={() => go('trends')}>트렌드 데일리 →</button>
        </section>
      </div>
    </div>
  )
}

function Kpi({ n, t, good, warn }) {
  return <div className={`ov-k ${good ? 'k-good' : ''} ${warn ? 'k-warn' : ''}`}><b>{n}</b><span>{t}</span></div>
}
function Money({ t, v, sub, tone, onClick }) {
  return <button type="button" className={`ov-m m-${tone}`} onClick={onClick}><span>{t}</span><b>{won(v)}</b><small>{sub}</small></button>
}
