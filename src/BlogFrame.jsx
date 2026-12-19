import { AGENTS, AGENT } from '../shared/constants.js'
import { fmtAgo } from '../shared/time.js'
import { SIDE, TAB, DEPT, AGENT_FACE, agentState } from './org.js'

/* 안쪽 화면 — 블로그형: 왼쪽 부서·팀 메뉴 · 가운데 내용 · 오른쪽 AI 에이전트 활동 (홈 '사무실'은 그대로) */
export default function BlogFrame({ ctx, tab, badges, runs, children }) {
  return (
    <div className="blog">
      <aside className="blog-l" aria-label="부서·팀 메뉴"><SideMenu ctx={ctx} tab={tab} badges={badges} /></aside>
      <div className="blog-c">{children}</div>
      <AgentRail ctx={ctx} tab={tab} runs={runs} />
    </div>
  )
}

/** 부서·팀 메뉴 — 큰 화면 왼쪽 + 모바일 '전체 메뉴'에서 같이 씀 */
export function SideMenu({ ctx, tab, badges, go = ctx.go }) {
  return SIDE.map((sec) => (
    <nav key={sec.h} className="bl-sec">
      <b className={`bl-h ${sec.g || sec.h === '전사' ? 'bl-dept' : ''}`}>{sec.h}</b>
      {(sec.items || []).map((k) => <Item key={k} k={k} tab={tab} go={go} badge={badges[k]} />)}
      {(sec.teams || []).map((t) => {
        const ppl = t.roles ? ctx.people.filter((m) => t.roles.includes(m.role)) : []
        return (
          <div key={t.t} className="bl-team">
            <span className="bl-t">{t.t}{ppl.length > 0 && <small>{ppl.map((m) => m.name.slice(-2)).join(' · ')}</small>}</span>
            {t.items.map((k) => <Item key={k} k={k} tab={tab} go={go} badge={badges[k]} />)}
          </div>
        )
      })}
    </nav>
  ))
}

function Item({ k, tab, go, badge }) {
  return (
    <button type="button" className="bl-i" aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
      {k === 'hq' ? '🏢 사무실 (홈)' : TAB[k]?.n}{badge > 0 && <i className="badge">{badge}</i>}
    </button>
  )
}

function AgentRail({ ctx, tab, runs }) {
  const here = DEPT[tab]?.agent
  const list = AGENTS.map((a) => ({ a, s: agentState(a.k, { settings: ctx.settings, runs, leads: ctx.data.leads }) }))
  list.sort((x, y) => (x.a.k === here ? -1 : y.a.k === here ? 1 : 0) || (x.s.st === 'working' ? -1 : y.s.st === 'working' ? 1 : 0))
  return (
    <aside className="blog-r" aria-label="AI 에이전트 활동">
      <b className="bl-h">AI 비서팀 활동</b>
      <ul className="ar-list">
        {list.map(({ a, s }) => (
          <li key={a.k} className={`st-${s.st} ${a.k === here ? 'here' : ''}`}>
            <button type="button" onClick={() => ctx.go('agents')}>
              <em aria-hidden="true">{AGENT_FACE[a.k]}</em>
              <span><b>{a.n}</b><small>{a.dept}</small><span className="ar-line">{s.st === 'working' ? '● 작업 중 · ' : s.st === 'off' ? '꺼짐 · ' : ''}{s.line}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <b className="bl-h">최근 한 일</b>
      <ol className="ar-runs">
        {runs.slice(0, 10).map((r) => (
          <li key={r.id}><button type="button" onClick={() => (r.leadId ? ctx.openLead(r.leadId) : ctx.go('agents'))}>
            <span className="ar-who">{AGENT_FACE[r.agent]} {AGENT[r.agent]?.n || r.agent}<small>{fmtAgo(r.at)}</small></span>
            <span className="ar-t">{r.title}</span>
          </button></li>
        ))}
        {!runs.length && <li className="muted small">아직 기록이 없어요</li>}
      </ol>
    </aside>
  )
}
