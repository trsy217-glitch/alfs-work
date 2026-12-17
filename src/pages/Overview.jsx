import { useEffect, useMemo, useState } from 'react'
import { overview } from '../../shared/dashboard.js'
import { todayStr } from '../../shared/time.js'
import { journalApi, jobsApi, stockApi, watchTrends } from '../store.js'

const won = (n) => `${(n || 0).toLocaleString('ko-KR')}원`
const ROLE_N = { admin: '대표', tm: 'TM', sales: '영업', lead: '영업팀장', manager: '파트너샵 관리' }

/** 한눈에 보기 — 고객 흐름 · 오늘 · 사람별 · 재고·돈 · 트렌드 */
export default function Overview({ ctx }) {
  const [stock, setStock] = useState([])
  const [jobs, setJobs] = useState([])
  const [journals, setJournals] = useState([])
  const [trend, setTrend] = useState(null)
  useEffect(() => stockApi.watch(setStock), [])
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => journalApi.watch(ctx.isAdmin ? null : ctx.user.id, setJournals, 200), [ctx.isAdmin, ctx.user.id])
  useEffect(() => watchTrends((r) => setTrend(r.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null), 3), [])
  const today = todayStr()
  const o = useMemo(() => overview({ ...ctx.data, stock, jobs, journals }, today, Number(ctx.settings?.stockSafety) || 10), [ctx.data, stock, jobs, journals, today, ctx.settings])
  const max = Math.max(1, ...o.flow.map((f) => f.n2))
  const people = ctx.isAdmin ? o.people : o.people.filter((p) => p.id === ctx.user.id)
  const go = (tab) => ctx.go(tab)

  return (
    <div className="ov">
      <div className="ov-head"><h1 className="h">한눈에 보기</h1><span className="muted small">{today.slice(5).replace('-', '/')} · 고객 {o.total}곳</span><button type="button" className="btn-ghost sm" onClick={() => ctx.addLead()}>+ 고객 추가</button></div>

      <section className="ov-kpi">
        <Kpi n={o.kpi.calls} t="오늘 통화" />
        <Kpi n={o.kpi.meetings} t="오늘 미팅" />
        <Kpi n={o.kpi.newLeads} t="오늘 새 고객" />
        <Kpi n={o.kpi.wonMonth} t="이번 달 계약" good />
        <Kpi n={o.kpi.late} t="밀린 일" warn={o.kpi.late > 0} />
      </section>

      <section className="card ov-card">
        <h2 className="ov-h">고객 흐름 <small className="muted">누르면 그 화면으로</small></h2>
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
          <h2 className="ov-h">{ctx.isAdmin ? '팀 오늘' : '내 오늘'}</h2>
          <table className="ov-table">
            <thead><tr><th>이름</th><th>오늘 할 일</th><th>밀린 일</th><th>오늘 기록</th><th>맡은 업무</th><th>업무일지</th></tr></thead>
            <tbody>{people.map((p) => (
              <tr key={p.id}>
                <td><b>{p.name}</b> <small className="muted">{ROLE_N[p.role] || ''}</small></td>
                <td>{p.today}</td>
                <td className={p.late ? 'ov-warn' : ''}>{p.late}</td>
                <td>{p.did}</td>
                <td>{p.jobs}</td>
                <td>{p.journal === 'today' ? <span className="ov-ok">오늘 씀</span> : p.journal === 'yesterday' ? <span className="muted">어제 씀</span> : <span className="ov-warn">안 씀</span>}</td>
              </tr>
            ))}</tbody>
          </table>
          <button type="button" className="link small" onClick={() => go('journal')}>업무일지 보기 →</button>
        </section>

        <section className="card ov-card">
          <h2 className="ov-h">미네랄 재고</h2>
          {o.levels.length ? <ul className="ov-list">{o.levels.map((x) => <li key={x.item} className={x.low ? 'ov-warn' : ''}><span>{x.item}</span><b>{x.left}</b>{x.low && <small>안전재고 미만</small>}</li>)}</ul> : <p className="muted small">재고 기록이 없어요.</p>}
          <ul className="ov-list ov-money">
            <li><span>이번 달 출고</span><b>{o.money.qtyMonth}병</b></li>
            {ctx.isAdmin && <li><span>이번 달 출고 금액</span><b>{won(o.money.salesMonth)}</b></li>}
            {ctx.isAdmin && <li className={o.money.receiveN ? 'ov-warn' : ''}><span>받을 돈 (미결제 출고 {o.money.receiveN}건)</span><b>{won(o.money.receive)}</b></li>}
            {ctx.isAdmin && <li><span>줄 돈 (미결제 입고 {o.money.payN}건)</span><b>{won(o.money.pay)}</b></li>}
          </ul>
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
