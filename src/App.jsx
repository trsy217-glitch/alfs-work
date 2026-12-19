import { useEffect, useMemo, useRef, useState } from 'react'
import { AuthProvider, useAuth, inAppBrowser, openInExternalBrowser } from './auth.jsx'
import {
  demo, watchMyMember, watchMembers, requestJoin, claimInvite, watchLeads, watchEvents, watchActivity, watchExpenses, watchContents, watchSettings, watchAgentRuns, setMember,
  journalApi,
} from './store.js'
import { ROLES, OPEN_STAGES, AGENT, salesOf } from '../shared/constants.js'
import Journal, { JournalSheet, journalDue } from './pages/Journal.jsx'
import Trends from './pages/Trends.jsx'
import CustomerSheets from './pages/CustomerSheets.jsx'
import BlogFrame, { SideMenu } from './BlogFrame.jsx'
import MobileBar from './MobileBar.jsx'
import { SecretaryCard } from './pages/Secretary.jsx'
import PartnerHub from './pages/PartnerHub.jsx'
import { TABS, TAB, NAV, groupOf, DEPT, AGENT_FACE, agentState, deptPeople, mainNav } from './org.js'
import Hq from './pages/Hq.jsx'
import InstallCard from './Install.jsx'
import { buildTasks, isMine } from '../shared/work.js'
import { todayStr } from '../shared/time.js'
import { ADMIN_EMAILS } from './config.js'
import Today from './pages/Today.jsx'
import Leads, { LeadForm } from './pages/Leads.jsx'
import LeadDetail from './pages/LeadDetail.jsx'
import Schedule from './pages/Schedule.jsx'
import Expenses from './pages/Expenses.jsx'
import Marketing from './pages/Marketing.jsx'
import Partners from './pages/Partners.jsx'
import Agents from './pages/Agents.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Team from './pages/Team.jsx'
import Report from './pages/Report.jsx'
import Stock from './pages/Stock.jsx'
import Trial from './pages/Trial.jsx'
import Meeting from './pages/Meeting.jsx'
import Overview from './pages/Overview.jsx'
import { handoffs, pendingFor } from '../shared/handoff.js'
import './styles.css'

export default function App() {
  return <AuthProvider><Root /></AuthProvider>
}

function Root() {
  const auth = useAuth()
  const [me, setMe] = useState(undefined)
  useEffect(() => { if (!auth.user) { setMe(undefined); return } return watchMyMember(auth.user, setMe) }, [auth.user])
  if (auth.loading || (auth.user && me === undefined)) return <Shell><p className="muted center pad">불러오는 중…</p></Shell>
  if (!auth.user) return <Gate auth={auth} />
  if (!me) return <Join user={auth.user} onOut={auth.signOut} />
  // 역할이 정해지지 않은 계정: 메뉴만 둘러볼 수 있고, 내용·이름은 *** 로 가림 (실제 데이터는 읽지 않음 — Firestore 규칙도 막음)
  if (me.role === 'pending') return <Locked me={me} onOut={auth.signOut} />
  return <Main user={auth.user} me={me} onOut={auth.signOut} />
}

const Shell = ({ children }) => <div className="app"><div className="wrap">{children}</div></div>
const Brand = () => <div className="brand">ALFS<small>워크</small></div>

function Gate({ auth }) {
  const inApp = inAppBrowser()
  const [msg, setMsg] = useState(auth.error || '')
  return (
    <div className="app"><div className="wrap gate">
      <Brand />
      <h1>사람은 현장에서,<br />정리는 에이전트가</h1>
      <p className="muted">알프스 팀 전용입니다. 고객 발굴부터 미팅·계약·파트너샵 관리, 비용 정산과 마케팅까지 한 앱에서 함께 봅니다. 회사에서 안내받은 Google 계정으로 로그인해 주세요.</p>
      {inApp ? (
        <div className="stack">
          <p>{inApp === 'kakao' ? '카카오톡' : '앱'} 안의 브라우저에서는 Google 로그인이 막혀 있어요. 크롬·사파리에서 열어 주세요.</p>
          {inApp === 'kakao' && <button type="button" className="btn-primary" onClick={openInExternalBrowser}>기본 브라우저로 열기</button>}
        </div>
      ) : (
        <button type="button" className="btn-primary" onClick={async () => { setMsg(''); const r = await auth.signInWithGoogle(); if (r.error) setMsg(r.error) }}>
          {auth.demo ? '체험 모드로 시작하기' : 'Google 계정으로 로그인'}
        </button>
      )}
      {msg && <p className="err">{msg}</p>}
      <InstallCard />
    </div></div>
  )
}

function Join({ user, onOut }) {
  const [checking, setChecking] = useState(true)
  useEffect(() => { let on = true; claimInvite(user).catch(() => false).finally(() => on && setChecking(false)); return () => { on = false } }, [user])
  const [name, setName] = useState(user.name || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const isAdmin = ADMIN_EMAILS.includes(user.email)
  if (checking) return <Shell><p className="muted center pad">팀원 등록을 확인하는 중…</p></Shell>
  return (
    <div className="app"><form className="wrap gate" onSubmit={async (e) => {
      e.preventDefault(); if (!name.trim()) return setErr('이름을 적어 주세요.')
      setBusy(true); setErr('')
      try { await requestJoin(user, name, isAdmin ? 'admin' : 'pending') } catch { setErr('등록하지 못했어요. 잠시 후 다시 눌러 주세요.') } finally { setBusy(false) }
    }}>
      <Brand />
      <h1>처음 오셨네요</h1>
      <p className="muted">{isAdmin ? '대표 계정입니다. 이름을 적으면 바로 시작합니다.' : '아직 팀원으로 등록되지 않은 계정이에요. 이름을 적고 가입을 요청하면 대표가 역할을 정해 줍니다. 미리 등록을 부탁했다면 그때 알려 준 Google 계정으로 로그인했는지 확인해 주세요.'}</p>
      <label className="field"><span>이름</span><input id="joinName" className="inp" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} /></label>
      {err && <p className="err">{err}</p>}
      <button className="btn-primary" disabled={busy}>{isAdmin ? '시작하기' : '가입 요청'}</button>
      <p className="muted small">{user.email} · <button type="button" className="link" onClick={onOut}>다른 계정으로</button></p>
    </form></div>
  )
}


/* ─────────────── 권한 대기: 메뉴만 보기 ─────────────── */
const LOCK_INFO = {
  today: '오늘 할 일 — 오늘 내 미팅·재통화·내 고객',
  hq: '가상 사무실 — 부서별 방과 팀원·AI 비서팀이 일하는 모습을 보는 첫 화면',
  dash: '대시보드 — 기간별 고객 흐름 · 팀 · 매출·매입·비용·결제 · 재고 · 트렌드', ceo: '대표 승인·직원 관리', scout: '전화 발굴 → 미팅 예약', sales: '대면 미팅 → 계약 협의',
  trial: '체험·위탁 예비샵 · 팀장 7일 체크 → 파트너샵·미결', partners: '계약 후 관리·재발주',
  sheets: '고객 리스트 3시트 — TM 명단 · 영업·예비샵 · 파트너샵', journal: '하루 업무일지 — 체크로 자동 분류 · 모아보기 · 개인 구글 시트', trends: '매일 SNS 트렌드·이슈 키워드·콘텐츠 제안', partnerhub: '파트너샵 시스템(준비 중) · 알프스 요정 안내',
  stock: '미네랄 입고·출고·결제 · 남은 재고', finance: '비용·영수증 · 매출·매입 · 차량운행일지',
  marketing: '콘텐츠·SNS·유튜브 스튜디오', schedule: '팀 일정', report: '주간 고객 리포트',
  meeting: '팀회의 안건·기록 · 읽음 체크 · 수정·피드백',
  agents: 'AI 비서팀 에이전트 상태·기록', team: '팀원·역할·텔레그램 연결',
}
function Locked({ me, onOut }) {
  const [tab, setTab] = useState(readTab)
  const go = (k) => { setTab(k); try { window.history.replaceState(null, '', `#${k}`) } catch { /* 무시 */ } }
  const cur = TABS.find((x) => x.k === tab)
  const rows = [1, 2, 3, 4, 5]
  return (
    <div className="shell">
      <header className="hdr">
        <div className="hdr-row">
          <span className="hdr-mark" aria-hidden="true">◎</span>
          <div className="hdr-crumb"><span className="brand">ALFS<small>워크</small></span>{tab !== 'hq' && <><span className="sep">/</span><b>{cur?.n}</b></>}</div>
          <div className="me"><span className="role role-pending">{ROLES.pending.short}</span><span className="me-n">{me.name}</span></div>
        </div>
        <nav className="hdr-tabs" aria-label="메뉴">
          {TABS.map((n) => <button type="button" key={n.k} aria-current={tab === n.k ? 'page' : undefined} onClick={() => go(n.k)}>{n.n}</button>)}
        </nav>
      </header>
      <main className="screen">
        <div className="screen-in">
          <div className="locked-note" role="status">
            <b>권한 대기 중 · 메뉴만 볼 수 있어요</b>
            <span>대표가 '설정 → 팀원'에서 역할을 정해 주면 실제 내용이 열려요. 그 전에는 고객·금액·이름이 *** 로 가려집니다.</span>
            <button type="button" className="link" onClick={onOut}>로그아웃</button>
          </div>
          <section className="locked-page" aria-label={`${cur?.n} (가려짐)`}>
            <h1 className="h">{cur?.n}</h1>
            <p className="muted small">{LOCK_INFO[tab] || ''}</p>
            <div className="sum locked-sum"><div className="sum-l">***</div><div className="sum-t num">***</div></div>
            <div className="list">
              {rows.map((i) => (
                <div key={i} className="xrow locked-row" aria-hidden="true">
                  <span className="xthumb">***</span>
                  <span className="xmid"><span className="xt">*** · ***</span><span className="xs">*** · *** · ***</span></span>
                  <span className="xr"><span className="xamt num">***</span></span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </div>
  )
}

/* ─────────────── 본 화면 ─────────────── */
// 첫 화면은 '오늘 할 일' — 3D 사무실(hq)은 '더보기'에서
const readTab = () => { const h = window.location.hash.slice(1); return TABS.some((n) => n.k === h) ? h : 'today' }

function Main({ user, me, onOut }) {
  const [tab, setTab] = useState(readTab)
  const [leads, setLeads] = useState(null)
  const [members, setMembers] = useState([])
  const [events, setEvents] = useState([])
  const [activity, setActivity] = useState([])
  const [expenses, setExpenses] = useState([])
  const [contents, setContents] = useState([])
  const [runs, setRuns] = useState([])
  const [settings, setSettings] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [adding, setAdding] = useState(null)
  const [moreOpen, setMoreOpen] = useState(false)   // '더보기' 전체 메뉴 펼침
  const [toast, setToast] = useState('')
  const [err, setErr] = useState('')
  const t = useRef(0)
  const screen = useRef(null)
  const tabsRef = useRef(null)
  const lastIn = useRef({}) // 부서별로 마지막에 본 화면
  const say = (m) => { setToast(m); clearTimeout(t.current); t.current = setTimeout(() => setToast(''), 2400) }
  // 대표 계정(config.js)은 언제나 대표 — 역할이 잘못 들어가 있으면 바로 고침
  const owner = ADMIN_EMAILS.includes(String(user.email || '').toLowerCase())
  const isAdmin = me.role === 'admin' || owner
  useEffect(() => { if (owner && me.role !== 'admin') setMember(user.id, { role: 'admin' }).catch(() => {}) }, [owner, me.role, user.id])

  useEffect(() => watchLeads(setLeads, () => setErr('고객 목록을 불러오지 못했어요. 승인된 계정인지, Firestore 규칙이 게시됐는지 확인해 주세요.')), [])
  useEffect(() => watchMembers(setMembers), [])
  useEffect(() => watchEvents(setEvents), [])
  useEffect(() => watchActivity(setActivity), [])
  useEffect(() => watchExpenses(isAdmin ? null : user.id, setExpenses), [isAdmin, user.id])
  useEffect(() => watchContents(setContents), [])
  useEffect(() => watchAgentRuns(setRuns, 40), [])
  useEffect(() => watchSettings(setSettings), [])
  // 업무일지: 들어오면 팝업 (오전엔 어제 것이 비었으면 어제, 아니면 오늘) — '나중에 쓰기'는 이 탭을 닫을 때까지
  const [myJournals, setMyJournals] = useState(null)
  const [jPop, setJPop] = useState(null)
  const jAsked = useRef(false)
  useEffect(() => journalApi.watch(user.id, setMyJournals, 60), [user.id])
  useEffect(() => {
    if (!myJournals || leads === null || jAsked.current) return
    jAsked.current = true
    const later = (d) => { try { return sessionStorage.getItem(`alfs_journal_later_${d}`) === '1' } catch { return false } }
    const d = journalDue(myJournals, later)
    if (d) setJPop(d)
  }, [myJournals, leads])
  useEffect(() => { const f = () => { setTab(readTab()); setOpenId(null); setMoreOpen(false) }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }, [])
  useEffect(() => { screen.current?.scrollTo(0, 0); tabsRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ inline: 'center', block: 'nearest' }) }, [tab])
  const go = (k) => { setOpenId(null); setMoreOpen(false); if (window.location.hash !== `#${k}`) window.location.hash = k; setTab(k) }
  useEffect(() => { const k = (e) => e.key === 'Escape' && setMoreOpen(false); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [])

  const ctx = useMemo(() => {
    const map = Object.fromEntries(members.map((m) => [m.id, m]))
    map[user.id] = { ...(map[user.id] || {}), ...me }
    return {
      user, me, members, say, go, isAdmin, settings: settings || { approvalLimit: 20000, agents: {} },
      nameOf: (id) => (id ? map[id]?.name || '팀원' : ''),
      roleOf: (id) => map[id]?.role,
      people: members.filter((m) => m.role !== 'pending'),
      openLead: setOpenId,
      addLead: (preset = {}) => setAdding(preset),
      data: { leads: leads || [], events, activity, expenses, contents, members },
    }
  }, [members, me, user, leads, events, activity, expenses, contents, settings, isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

  const open = leads?.find((l) => l.id === openId)
  const today = todayStr()
  const badges = useMemo(() => {
    const tasks = buildTasks(leads || [], events)
    const mine = tasks.filter((x) => isMine(x, user.id) && x.day <= today && !x.done).length
    const ack = (leads || []).filter((l) => OPEN_STAGES.includes(l.stage) && l.appt && !l.apptAck && salesOf(l).includes(user.id)).length
    const ho = pendingFor(handoffs(leads || [], members, today), user.id)   // 영업부 전달 — 내가 아직 확인 안 한 것
    return {
      today: mine + ack,
      ceo: mine + ack + (isAdmin ? expenses.filter((e) => e.status === 'pending').length : 0),
      finance: isAdmin ? expenses.filter((e) => e.status === 'pending').length : 0,
      marketing: isAdmin ? contents.filter((c) => c.status === 'review').length : 0,
      team: members.filter((m) => m.role === 'pending').length,
      journal: myJournals && !myJournals.some((j) => j.date === today) ? 1 : 0,
      ...(ho ? { sales: ho, dash: ho } : {}),
    }
  }, [leads, events, expenses, contents, members, user.id, today, isAdmin, myJournals])

  const cur = TABS.find((x) => x.k === tab)
  const dept = DEPT[tab]
  const grp = groupOf(tab)
  if (grp) lastIn.current[grp.g] = tab
  const page = leads === null ? <p className="muted center pad">불러오는 중…</p>
    : tab === 'today' ? <Today ctx={ctx} />
    : tab === 'hq' ? <Hq ctx={ctx} runs={runs} />
      : tab === 'dash' ? <Overview ctx={ctx} />
      : tab === 'ceo' ? <CeoRoom ctx={ctx} />
        : tab === 'scout' ? <Leads ctx={ctx} preset="scout" key="scout" />
          : tab === 'sales' ? <Leads ctx={ctx} preset="sales" key="sales" />
            : tab === 'partners' ? <Partners ctx={ctx} />
              : tab === 'trial' ? <Trial ctx={ctx} />
              : tab === 'stock' ? <Stock ctx={ctx} />
              : tab === 'finance' ? <Expenses ctx={ctx} />
                : tab === 'marketing' ? <Marketing ctx={ctx} />
                  : tab === 'schedule' ? <Schedule ctx={ctx} />
                    : tab === 'report' ? <Report ctx={ctx} />
                    : tab === 'meeting' ? <Meeting ctx={ctx} />
                    : tab === 'journal' ? <Journal ctx={ctx} />
                    : tab === 'trends' ? <Trends ctx={ctx} />
                    : tab === 'sheets' ? <CustomerSheets ctx={ctx} />
                    : tab === 'partnerhub' ? <PartnerHub ctx={ctx} />
                    : tab === 'agents' ? <Agents ctx={ctx} />
                      : <Team ctx={ctx} onOut={onOut} />

  return (
    <div className={`shell ${tab === 'hq' ? '' : 'is-blog'}`}>
      <header className="hdr">
        <div className="hdr-row">
          {tab !== 'hq'
            ? <button type="button" className="hdr-back" onClick={() => (openId ? setOpenId(null) : go('today'))} aria-label={openId ? '목록으로' : '오늘 할 일로'}>‹</button>
            : <span className="hdr-mark" aria-hidden="true">◎</span>}
          <div className="hdr-crumb">
            <button type="button" className="brand" onClick={() => go('today')}>ALFS<small>워크</small></button>
            {grp && <><span className="sep">/</span><span>{grp.n}</span></>}
            {tab !== 'hq' && <><span className="sep">/</span><b>{grp ? cur?.n : dept?.n || cur?.n}</b></>}
            {open && <><span className="sep">/</span><span className="crumb-lead">{open.name}</span></>}
          </div>
          <div className="me"><span className={`role role-${me.role}`}>{ROLES[me.role]?.short}</span><span className="me-n">{me.name}</span></div>
        </div>
        <nav className="hdr-tabs" ref={tabsRef} aria-label="주 메뉴">
          {mainNav(me.role).map((m) => {
            const on = tab === m.k || (m.on && m.on.includes(tab))
            const sum = m.on ? m.on.reduce((a, k) => a + (badges[k] || 0), 0) : (badges[m.k] || 0)
            return (
              <button type="button" key={m.k} aria-current={on ? 'page' : undefined} onClick={() => go(m.k)}>
                {m.n}{sum > 0 && <i className="badge">{sum}</i>}
              </button>
            )
          })}
          <button type="button" className="nav-more" aria-expanded={moreOpen} aria-controls="more-menu" onClick={() => setMoreOpen((v) => !v)}>더보기 {moreOpen ? '▴' : '▾'}</button>
          <a className="hdr-link" href="https://alfs.kr" target="_blank" rel="noopener noreferrer">alfs.kr ↗</a>
        </nav>
        {moreOpen && (
          <div className="more-menu" id="more-menu" role="navigation" aria-label="전체 메뉴 (더보기)" onClick={(e) => e.target === e.currentTarget && setMoreOpen(false)}>
            <div className="more-in">
              <div className="more-h"><b>전체 메뉴</b><button type="button" className="x" aria-label="닫기" onClick={() => setMoreOpen(false)}>×</button></div>
              <SideMenu ctx={ctx} tab={tab} badges={badges} go={(k) => { setMoreOpen(false); go(k) }} moreDefault />
            </div>
          </div>
        )}
        {grp && (
          <nav className="hdr-sub" aria-label={`${grp.n} 메뉴`}>
            {grp.tabs.map((k) => (
              <button type="button" key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
                {TAB[k].n}{badges[k] > 0 && <i className="badge">{badges[k]}</i>}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="screen" ref={screen}>
        <div className={`screen-in ${tab === 'hq' ? 'is-hq' : 'is-blog'}`}>
          {demo && tab === 'hq' && <p className="demo">{import.meta.env.VITE_PREVIEW_SEED ? '미리보기 · 고객·비용·일정은 예시 데이터예요. 고치면 이 브라우저에만 저장되고, AI 에이전트·텔레그램은 실제 연결 후 동작해요.' : '체험 모드 · 이 브라우저에만 저장되고 AI 에이전트·텔레그램은 꺼져 있어요.'}</p>}
          {tab === 'hq' && <InstallCard compact dismissible />}
          {tab === 'hq' ? <>
            {err && <p className="err">{err}</p>}
            {page}
          </> : (
            <BlogFrame ctx={ctx} tab={tab} badges={badges} runs={runs}>
              {err && <p className="err">{err}</p>}
              {dept && <DeptBar d={dept} ctx={ctx} runs={runs} />}
              {page}
            </BlogFrame>
          )}
        </div>
      </main>

      {open && <LeadDetail lead={open} ctx={ctx} onClose={() => setOpenId(null)} />}
      {adding && <LeadForm ctx={ctx} preset={adding} onClose={() => setAdding(null)} onSaved={(id) => { setAdding(null); setOpenId(id); say('고객을 등록했어요') }} />}
      {jPop && myJournals && <JournalSheet ctx={ctx} date={jPop} journals={myJournals} onClose={() => setJPop(null)} onLater={() => { try { sessionStorage.setItem(`alfs_journal_later_${jPop}`, '1') } catch { /* 저장 못 해도 닫기만 */ } setJPop(null) }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
      {!open && <MobileBar ctx={ctx} tab={tab} badges={badges} />}
    </div>
  )
}

/* 부서 머리줄 — 부서 이름·담당자·에이전트 상태 */
function DeptBar({ d, ctx, runs }) {
  const s = agentState(d.agent, { settings: ctx.settings, runs, leads: ctx.data.leads })
  const ppl = deptPeople(d, ctx.people)
  return (
    <section className="deptbar">
      <div className="deptbar-t"><h1>{d.n}</h1><span className="muted">{d.sub}</span></div>
      <div className="deptbar-m">
        <span className="deptbar-people">{ppl.length ? ppl.map((m) => <span key={m.id} className="person-chip"><span className="ava">{m.name.slice(-2)}</span>{m.name}{m.title && <small>{m.title}</small>}{m.freelance && <small className="fl">프리랜서</small>}</span>) : <span className="muted small">담당자 미정 · 설정에서 역할을 정해 주세요</span>}</span>
        <button type="button" className={`agent-chip st-${s.st}`} onClick={() => ctx.go('agents')}>
          <em aria-hidden="true">{AGENT_FACE[d.agent]}</em><b>{AGENT[d.agent].n} 에이전트</b><span>{s.st === 'working' ? '작업 중' : s.st === 'off' ? '꺼짐' : '대기 중'} · {s.line}</span>
        </button>
      </div>
    </section>
  )
}

/* 대표실 — 오늘 / 경영 현황 */
function CeoRoom({ ctx }) {
  const [v, setV] = useState('today')
  return (
    <>
      {ctx.isAdmin && (
        <div className="seg seg-sm subnav">
          <button type="button" aria-pressed={v === 'today'} onClick={() => setV('today')}>오늘</button>
          <button type="button" aria-pressed={v === 'dash'} onClick={() => setV('dash')}>경영 현황</button>
        </div>
      )}
      <div className="add-row"><button type="button" className="btn-ghost sm" onClick={() => ctx.addLead({ start: 'met' })}>+ 고객 추가 (이미 만난 고객)</button><button type="button" className="btn-ghost sm" onClick={() => ctx.addLead({ start: 'new' })}>+ 발굴 명단에 추가</button></div>
      {v === 'today' && <SecretaryCard ctx={ctx} />}
      {v === 'dash' && ctx.isAdmin ? <Dashboard ctx={ctx} /> : <Today ctx={ctx} />}
    </>
  )
}
