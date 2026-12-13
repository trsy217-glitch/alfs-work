import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { AGENT, ROLES } from '../../shared/constants.js'
import { buildTasks, isMine } from '../../shared/work.js'
import { fmtAgo, kst, todayStr } from '../../shared/time.js'
import { KIND } from '../../shared/report.js'
import { JOB_STATUS, OPEN_JOB, isAiJob, jobAgent, routeJob } from '../../shared/jobs.js'
import { DEPTS, agentState } from '../org.js'
import { jobsApi, watchBrainStats, brainAsk, callAgent } from '../store.js'
import { ls } from '../safeStorage.js'
import { Sheet } from '../ui.jsx'

const Office3D = lazy(() => import('./Office3D.jsx'))

/*
  가상 사무실 — 알프스 워크 첫 화면
  · 3D 사무실(기본) / 2D 도면 — 방 = 부서, 캐릭터 = 팀원 + AI 비서팀
  · 업무 맡기기: 팀원 또는 AI 비서팀에게. AI 에게 맡기면 회의실에 모였다가 → 자리로 가서 일하고 → 검토 대기로
  · 알파 Brain: 쌓인 고객 기록·회의록이 지식이 되고, 고객별로 학습한 프로필을 근거로 답하고 일함
  · 기존 고객·기록·일정은 읽기만 합니다 (업무·지식은 새 자리 jobs · brain 에만 씀)
*/

const W = 960, H = 640

// 방 — x·y·w·h 는 사무실 도면 좌표
export const ROOMS = [
  { k: 'ceo', n: '대표실', tab: 'ceo', x: 0, y: 0, w: 230, h: 260, floor: '#E6B98C', alt: '#DFAF80' },
  { k: 'meeting', n: '팀회의실', tab: 'meeting', x: 230, y: 0, w: 270, h: 260, floor: '#EBC79F', alt: '#E4BD93' },
  { k: 'plan', n: '기획부', tab: 'marketing', x: 500, y: 0, w: 230, h: 260, floor: '#CFE0E6', alt: '#C3D7DE', tile: true },
  { k: 'ai', n: 'AI 비서팀 라운지', tab: 'agents', x: 730, y: 0, w: 230, h: 260, floor: '#D9D2EE', alt: '#CEC6E6', tile: true },
  { k: 'sales', n: '영업부', tab: 'sales', x: 0, y: 260, w: 460, h: 380, floor: '#EAB98A', alt: '#E2AE7E' },
  { k: 'logi', n: '물류부', tab: 'stock', x: 460, y: 260, w: 240, h: 380, floor: '#D5DCCB', alt: '#CBD3C0', tile: true },
  { k: 'admin', n: '경영지원', tab: 'finance', x: 700, y: 260, w: 260, h: 380, floor: '#EDCFA8', alt: '#E5C59C' },
]
const ROOM = Object.fromEntries(ROOMS.map((r) => [r.k, r]))

// 영업부 안의 구역 (두 번째 그림의 4개 칸)
const ZONES = [
  { k: 'scout', n: '고객발굴 (TM)', tab: 'scout', x: 22, y: 352, w: 200, h: 104 },
  { k: 'meet', n: '업체 미팅', tab: 'sales', x: 238, y: 352, w: 200, h: 104 },
  { k: 'trial', n: '예비샵 (7일)', tab: 'trial', x: 22, y: 486, w: 200, h: 124 },
  { k: 'partners', n: '파트너샵', tab: 'partners', x: 238, y: 486, w: 200, h: 124 },
]

// 자리 (캐릭터 발 위치)
const SEATS = {
  ceo: [[72, 182], [162, 182], [116, 222]],
  plan: [[560, 176], [668, 176], [612, 222]],
  ai: [[846, 168], [790, 222], [900, 222]],
  scout: [[74, 418], [168, 418], [120, 440]],
  meet: [[290, 418], [384, 418], [336, 440]],
  trial: [[74, 578], [168, 578], [120, 600]],
  partners: [[290, 578], [384, 578], [336, 600]],
  logi: [[540, 560], [628, 560], [584, 600]],
  admin: [[764, 408], [880, 408], [764, 560], [880, 560], [822, 600]],
}
const ROLE_SPOT = { admin: 'ceo', tm: 'scout', sales: 'meet', lead: 'trial', manager: 'partners' }
const AGENT_SPOT = { secretary: 'ai', scout: 'scout', sales: 'meet', shop: 'partners', marketing: 'plan', finance: 'admin', stock: 'logi' }
const SPOT_ROOM = { ceo: 'ceo', plan: 'plan', ai: 'ai', scout: 'sales', meet: 'sales', trial: 'sales', partners: 'sales', logi: 'logi', admin: 'admin' }
// 세 번째 그림의 이름: 1호 알파(총괄) · 2호 코디(영업·파트너) · 3호 매니저(마케팅·스토어)
const AGENT_NICK = { secretary: '알파', sales: '코디', marketing: '매니저', scout: '발굴', shop: '샵관리', finance: '정산', stock: '재고' }
const AGENT_COLOR = { secretary: '#7C3AED', scout: '#0EA5E9', sales: '#F43F5E', shop: '#10B981', marketing: '#F59E0B', finance: '#6366F1', stock: '#84CC16' }
const HAIR = ['#3B2416', '#1F1A17', '#6B3F1F', '#8A5A2B', '#2E2A3B', '#4A2C2A']
const SHIRT = { admin: '#1E3A8A', tm: '#0F766E', sales: '#B91C1C', lead: '#7C2D12', manager: '#15803D' }
const CHAT = ['커피 한잔?', '잘 되가요?', '오 멋진데요!', '그거 봤어요?', '점심 뭐 먹죠?', '파이팅!', '이거 확인 부탁해요']

const TABS_OF = {
  ceo: [['ceo', '오늘 할 일'], ['journal', '업무일지']], meeting: [['meeting', '팀회의'], ['schedule', '전사 일정']], plan: [['marketing', '마케팅·SNS'], ['trends', '트렌드 데일리'], ['report', '성과 리포트']],
  ai: [['agents', 'AI 비서팀'], ['partnerhub', '파트너샵 · 알프스 요정'], ['team', '팀·설정']], sales: [['scout', '고객발굴'], ['sales', '업체 미팅'], ['trial', '예비샵'], ['partners', '파트너샵 관리']],
  logi: [['stock', '미네랄 재고']], admin: [['finance', '매출·정산']],
}

const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) }
const inner = (r) => ({ x0: r.x + 24, x1: r.x + r.w - 24, y0: r.y + 70, y1: r.y + r.h - 22 })
const rnd = (a, b) => a + Math.random() * (b - a)

export default function Office({ ctx, runs }) {
  const { data, settings } = ctx
  const today = todayStr()
  const n = kst()
  const [jobs, setJobs] = useState([])
  const [brain, setBrain] = useState(null)
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => watchBrainStats(setBrain), [])
  const tasks = useMemo(() => buildTasks(data.leads, data.events), [data.leads, data.events])
  const baseLive = useMemo(() => Object.fromEntries(DEPTS.map((d) => [d.agent, agentState(d.agent, { settings, runs, leads: data.leads })])), [settings, runs, data.leads])
  // 맡긴 일을 하고 있는 AI 는 '작업 중'
  const live = useMemo(() => {
    const o = { ...baseLive }
    for (const j of jobs) if (isAiJob(j) && j.status === 'doing') { const k = jobAgent(j) || routeJob(j.title); if (o[k]?.st !== 'off') o[k] = { ...o[k], st: 'working', line: `작업 중 · ${j.title}` } }
    return o
  }, [baseLive, jobs])

  const cast = useMemo(() => {
    const used = {}
    const take = (spot) => { const list = SEATS[spot]; const i = used[spot] || 0; used[spot] = i + 1; const [x, y] = list[i % list.length]; return [x + (i >= list.length ? 14 : 0), y] }
    const out = []
    for (const k of Object.keys(AGENT_SPOT)) {
      const spot = AGENT_SPOT[k]; const [x, y] = take(spot)
      out.push({ id: `ai:${k}`, ai: k, name: `AI ${AGENT_NICK[k]}`, color: AGENT_COLOR[k], spot, room: SPOT_ROOM[spot], home: [x, y] })
    }
    for (const m of ctx.people) {
      const spot = ROLE_SPOT[m.role] || 'admin'; const [x, y] = take(spot); const h = hash(m.id)
      out.push({ id: m.id, m, name: m.name, color: SHIRT[m.role] || '#334155', hair: HAIR[h % HAIR.length], long: h % 3 === 0, spot, room: SPOT_ROOM[spot], home: [x, y] })
    }
    return out
  }, [ctx.people])
  const states = useMemo(() => Object.fromEntries(cast.map((c) => [c.id, c.ai ? live[c.ai]?.st || 'idle' : 'human'])), [cast, live])

  const [pos, setPos] = useState({})
  const [bubbles, setBubbles] = useState({})
  const [pick, setPick] = useState(null)
  const [gather, setGather] = useState(false)
  const [openJob, setOpenJob] = useState(null)
  const [brainOpen, setBrainOpen] = useState(false)
  const [view, setView] = useState(() => ls.get('alfs_office_view', '3d'))
  const [no3d, setNo3d] = useState(false)
  const setV = (v) => { setView(v); ls.set('alfs_office_view', v) }

  // 말풍선 띄우기
  const pop = (id, text, ms = 3800) => {
    if (!id || !text) return
    setBubbles((b) => ({ ...b, [id]: { text, at: Date.now() } }))
    setTimeout(() => setBubbles((b) => { const x = { ...b }; if (x[id]?.text === text) delete x[id]; return x }), ms)
  }

  // 업무가 생기거나 바뀌면 연출: 모였다가(회의실) → 자리로 → 일하고 → 완료
  const huddle = useRef(null)
  const seen = useRef(null)
  useEffect(() => {
    const prev = seen.current
    seen.current = Object.fromEntries(jobs.map((j) => [j.id, j.status]))
    if (!prev) return
    for (const j of jobs) {
      const target = isAiJob(j) ? `ai:${j.to === 'ai:auto' ? jobAgent(j) || routeJob(`${j.title} ${j.detail || ''}`) : j.to.slice(3)}` : j.to
      const tName = cast.find((c) => c.id === target)?.name || '팀원'
      if (!(j.id in prev)) {
        huddle.current = { ids: [...new Set([j.by, target, 'ai:secretary'])], until: Date.now() + 5200 }
        pop(j.by, `${tName}에게 맡겼어요`); setTimeout(() => pop(target, '알겠습니다! 회의실로 갈게요'), 700)
        if (j.to === 'ai:auto') setTimeout(() => pop('ai:secretary', `${tName}가 맡아요`), 1600)
        tickNow.current?.()
      } else if (prev[j.id] !== j.status) {
        if (j.status === 'doing') pop(target, `작업 시작 · ${j.title}`)
        if (j.status === 'review') pop(target, '완료! 검토 부탁해요', 6000)
        if (j.status === 'done') pop(j.by, '좋아요, 완료!')
      }
    }
  }, [jobs]) // eslint-disable-line react-hooks/exhaustive-deps

  // 걷기 — 몇 초마다 자기 방 안을 돌다 자리로. 회의 소집·업무 회의 땐 원탁으로
  const liveRef = useRef(live); liveRef.current = live
  const tickNow = useRef(null)
  useEffect(() => {
    const init = {}; cast.forEach((c) => { init[c.id] = { x: c.home[0], y: c.home[1], f: 1, walk: false } }); setPos(init)
    const table = (i, k) => { const a = (i / Math.max(k, 1)) * Math.PI * 2 + 0.4; return [365 + Math.cos(a) * 92, 168 + Math.sin(a) * 58] }
    const tick = () => {
      setPos((p) => {
        const next = { ...p }
        const h = huddle.current && huddle.current.until > Date.now() ? huddle.current : null
        const group = gather ? cast.map((c) => c.id) : h ? h.ids : []
        cast.forEach((c) => {
          const cur = next[c.id]; if (!cur) return
          const gi = group.indexOf(c.id)
          if (gi >= 0) { const [x, y] = table(gi, group.length); next[c.id] = { x, y, f: x > 365 ? -1 : 1, walk: true }; return }
          const st = liveRef.current[c.ai]?.st
          const atHome = Math.abs(cur.x - c.home[0]) < 2 && Math.abs(cur.y - c.home[1]) < 2
          if (c.ai && (st === 'working' || st === 'off')) { next[c.id] = { ...cur, x: c.home[0], y: c.home[1], walk: !atHome }; return }
          const away = !(Math.abs(cur.x - c.home[0]) < 2 && Math.abs(cur.y - c.home[1]) < 2)
          const inOwnRoom = (() => { const r = ROOM[c.room]; return cur.x > r.x && cur.x < r.x + r.w && cur.y > r.y && cur.y < r.y + r.h })()
          if (!inOwnRoom) { next[c.id] = { x: c.home[0], y: c.home[1], f: c.home[0] < cur.x ? -1 : 1, walk: true }; return }
          if (Math.random() > 0.28) { if (cur.walk) next[c.id] = { ...cur, walk: false }; return }
          const r = inner(ROOM[c.room])
          const [x, y] = away ? c.home : [rnd(r.x0, r.x1), rnd(r.y0, r.y1)]
          next[c.id] = { x, y, f: x < cur.x ? -1 : 1, walk: true }
        })
        return next
      })
    }
    tickNow.current = tick
    if (gather) setTimeout(tick, 60)
    const t = setInterval(tick, 2600)
    return () => clearInterval(t)
  }, [cast, gather])

  // 평소 말풍선 — 실제 상태(에이전트 할 일, 팀원 오늘 할 일·맡은 업무)를 말하고, 가끔 잡담
  const say = useRef(null)
  say.current = (c) => {
    if (c.ai) return liveRef.current[c.ai]?.st === 'off' ? 'zzz…' : liveRef.current[c.ai]?.line || '대기 중'
    const job = jobs.find((j) => j.to === c.id && ['todo', 'doing'].includes(j.status))
    if (job && Math.random() < 0.5) return `업무: ${job.title}`
    const mine = tasks.filter((t) => isMine(t, c.id) && t.day <= today && !t.done).length
    if (Math.random() < 0.3) return CHAT[Math.floor(Math.random() * CHAT.length)]
    return mine ? `오늘 할 일 ${mine}건!` : '오늘 일 끝~'
  }
  useEffect(() => {
    if (!cast.length) return undefined
    const t = setInterval(() => { const c = cast[Math.floor(Math.random() * cast.length)]; pop(c.id, say.current(c)) }, 2200)
    return () => clearInterval(t)
  }, [cast]) // eslint-disable-line react-hooks/exhaustive-deps

  // 시간대 (실제 브리핑 시간 기준)
  const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m }
  const am = hm(settings?.briefingTime || '08:30'), pm = hm(settings?.eveningTime || '17:00')
  const phases = [
    { t: '출근 전', s: 'AI 비서팀 준비 · Brain 밤사이 학습', on: n.hm < am },
    { t: `${settings?.briefingTime || '08:30'} 아침 브리핑`, s: '오늘 할 일·맡은 업무 → 담당 배당', on: n.hm >= am && n.hm < 600 },
    { t: '10:00 영업·운영', s: '미팅·통화 · 맡긴 일 처리 · 기록이 지식으로', on: n.hm >= 600 && n.hm < pm },
    { t: `${settings?.eveningTime || '17:00'} 마감`, s: '결과·재고 변동·검토할 일 → 텔레그램', on: n.hm >= pm },
  ]
  const night = n.hm >= 20 * 60 || n.hm < 7 * 60

  const myJobs = jobs.filter((j) => j.to === ctx.user.id && ['todo', 'doing'].includes(j.status))
  const myTasks = tasks.filter((t) => isMine(t, ctx.user.id) && t.day <= today && !t.done).sort((a, b) => a.at.localeCompare(b.at)).slice(0, 6)
  const toName = (j) => (isAiJob(j) ? `AI ${AGENT_NICK[jobAgent(j)] || (j.to === 'ai:auto' ? '알파(자동)' : '')}` : ctx.nameOf(j.to))
  const feed = useMemo(() => [
    ...data.activity.slice(0, 12).map((a) => ({ at: a.at, who: ctx.nameOf(a.by) || '팀원', to: a.leadName, what: KIND[a.type] || '기록', text: a.text, leadId: a.leadId })),
    ...runs.slice(0, 8).map((r) => ({ at: r.at, who: `AI ${AGENT_NICK[r.agent] || ''}`, ai: true, what: '', text: r.title })),
    ...jobs.slice(0, 8).map((j) => ({ at: j.doneAt || j.at, who: ctx.nameOf(j.by) || '팀원', to: toName(j), what: JOB_STATUS[j.status]?.n, text: j.title, job: j })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8), [data.activity, runs, jobs]) // eslint-disable-line react-hooks/exhaustive-deps

  const roomCount = {
    ceo: myTasks.length + myJobs.length,
    meeting: 0,
    plan: data.contents.filter((c) => c.status === 'review' || c.status === 'draft').length,
    ai: jobs.filter((j) => isAiJob(j) && ['todo', 'doing', 'review'].includes(j.status)).length,
    sales: data.leads.filter((l) => ['new', 'called', 'booked', 'met', 'nego', 'trial'].includes(l.stage)).length,
    logi: 0,
    admin: data.expenses.filter((e) => e.status === 'pending').length,
  }
  const working = Object.values(live).filter((s) => s.st === 'working').length
  const use3d = view === '3d' && !no3d
  const mapProps = { cast, pos, bubbles, states, counts: roomCount, night, onPick: (id) => setPick((p) => (p === id ? null : id)), onGo: ctx.go }

  return (
    <section className="office" aria-label="알프스 가상 사무실">
      <div className="office-top">
        <div className="office-title"><b>ALFS 가상 사무실</b><span className="office-live"><i />LIVE · {night ? '야간 · AI 비서팀 근무 중' : '사무실 가동 중'}</span></div>
        <div className="office-actions">
          <button type="button" className="office-brain" onClick={() => setBrainOpen(true)}>🧠 Brain · 지식 <b>{brain?.chunks ?? 0}</b> · 고객 {brain?.customers ?? 0}곳 학습</button>
          <span className="office-pill">AI {working ? `${working}명 작업 중` : '대기'} · 팀원 {ctx.people.length}명</span>
          <span className="seg-mini" role="group" aria-label="보기"><button type="button" aria-pressed={use3d} onClick={() => setV('3d')} disabled={no3d}>3D</button><button type="button" aria-pressed={!use3d} onClick={() => setV('2d')}>2D</button></span>
          <button type="button" className={`office-btn ${gather ? 'on' : ''}`} onClick={() => setGather((g) => !g)}>{gather ? '자리로 돌아가기' : '모두 회의실로'}</button>
        </div>
      </div>

      <div className="office-body">
        <div className="office-mapwrap">
          {use3d
            ? <Suspense fallback={<div className="o3 o3-wait">3D 사무실 여는 중…</div>}><Office3D rooms={ROOMS} zones={ZONES} {...mapProps} onFail={() => setNo3d(true)} /></Suspense>
            : <PixelMap {...mapProps} />}
          {use3d && <p className="o3-help">끌어서 돌려 보기 · 휠(두 손가락)로 확대 · 방·사람을 누르세요</p>}
          {no3d && <p className="o3-help">이 기기에서는 3D를 켤 수 없어 2D 도면으로 보여요</p>}
          {pick && <Card c={cast.find((x) => x.id === pick)} ctx={ctx} live={live} tasks={tasks} today={today} jobs={jobs} onClose={() => setPick(null)} />}
        </div>

        <aside className="office-side">
          <AssignBox ctx={ctx} cast={cast} />
          <section className="office-panel">
            <h3>오늘의 할 일 <i>{myTasks.length + myJobs.length}</i></h3>
            {myTasks.length + myJobs.length ? (
              <ul className="office-todo">
                {myJobs.map((j) => <li key={j.id}><button type="button" onClick={() => setOpenJob(j.id)}><span className="chk job" aria-hidden="true" /><span className="tt">{j.title}</span><small>업무{j.due ? ` ~${j.due.slice(5)}` : ''}</small></button></li>)}
                {myTasks.map((t) => (
                  <li key={t.id}><button type="button" onClick={() => (t.lead ? ctx.openLead(t.lead.id) : ctx.go('schedule'))}>
                    <span className={`chk ${t.day < today ? 'late' : ''}`} aria-hidden="true" /><span className="tt">{t.title}</span><small>{t.day < today ? '밀림' : t.at.slice(11, 16) || '오늘'}</small>
                  </button></li>
                ))}
              </ul>
            ) : <p className="office-empty">오늘 남은 일이 없어요</p>}
            <button type="button" className="office-go" onClick={() => ctx.go('ceo')}>오늘 할 일 전체 보기 →</button>
          </section>
          <JobBoard jobs={jobs} ctx={ctx} toName={toName} onOpen={setOpenJob} />
          <section className="office-panel">
            <h3>하루 업무 흐름</h3>
            <ol className="office-loop">{phases.map((p) => <li key={p.t} className={p.on ? 'on' : ''}><b>{p.t}</b><span>{p.s}</span></li>)}</ol>
          </section>
        </aside>
      </div>

      <section className="office-feed" aria-label="사무실 소식">
        {feed.length ? feed.map((f, i) => (
          <button type="button" key={i} className="feed-row" onClick={() => (f.job ? setOpenJob(f.job.id) : f.leadId ? ctx.openLead(f.leadId) : ctx.go('agents'))}>
            <b className={f.ai ? 'ai' : ''}>{f.who}</b>{f.to && <><span className="ar">→</span><span className="to">{f.to}</span></>}{f.what && <em>{f.what}</em>}<span className="tx">{f.text}</span><small>{fmtAgo(f.at)}</small>
          </button>
        )) : <p className="office-empty">아직 사무실 소식이 없어요</p>}
      </section>

      <section className="office-depts" aria-label="부서 바로가기">
        {ROOMS.map((r) => (
          <div key={r.k} className="odept">
            <b>{r.n}</b>
            <span>{TABS_OF[r.k].map(([k, l]) => <button type="button" key={k + l} onClick={() => ctx.go(k)}>{l}</button>)}</span>
          </div>
        ))}
      </section>
      <p className="office-hint">방을 누르면 그 부서로, 사람을 누르면 지금 하는 일이 보여요. 사무실은 기존 기록을 읽기만 하고, 업무와 Brain 지식은 따로 쌓여요.</p>

      {openJob && <JobSheet j={jobs.find((x) => x.id === openJob)} ctx={ctx} toName={toName} onClose={() => setOpenJob(null)} />}
      {brainOpen && <BrainSheet ctx={ctx} brain={brain} onClose={() => setBrainOpen(false)} />}
    </section>
  )
}

/* ── 2D 도면 ── */
function PixelMap({ cast, pos, bubbles, states, counts, night, onPick, onGo }) {
  return (
    <div className="office-map">
      <svg viewBox={`0 0 ${W} ${H}`} className={`office-svg ${night ? 'is-night' : ''}`} role="img" aria-label="사무실 도면 — 방을 누르면 그 부서로, 사람을 누르면 상세 정보">
        <defs>
          <pattern id="pl" width="40" height="12" patternUnits="userSpaceOnUse"><rect width="40" height="12" fill="rgba(0,0,0,0)" /><rect y="11" width="40" height="1" fill="rgba(90,50,20,.18)" /><rect x="22" width="1" height="12" fill="rgba(90,50,20,.12)" /></pattern>
          <pattern id="tl" width="24" height="24" patternUnits="userSpaceOnUse"><rect width="24" height="24" fill="none" stroke="rgba(60,70,90,.12)" /></pattern>
        </defs>
        <rect width={W} height={H} fill="#3B2A20" />
        {ROOMS.map((r) => <Room key={r.k} r={r} onGo={() => onGo(r.tab)} />)}
        {ZONES.map((z) => <g key={z.k} className="zone" onClick={(e) => { e.stopPropagation(); onGo(z.tab) }}><rect x={z.x} y={z.y} width={z.w} height={z.h} rx="4" fill="rgba(255,255,255,.16)" stroke="rgba(120,70,30,.35)" strokeDasharray="4 3" /></g>)}
        <Furniture />
        {ZONES.map((z) => (
          <g key={z.k} className="zone" onClick={(e) => { e.stopPropagation(); onGo(z.tab) }}>
            <rect x={z.x + 8} y={z.y - 9} width={z.n.length * 11 + 14} height="18" rx="3" fill="#5B3A22" />
            <text x={z.x + 15} y={z.y + 4} className="zone-t">{z.n}</text>
          </g>
        ))}
        {ROOMS.map((r) => <Sign key={r.k} r={r} count={counts[r.k]} onGo={() => onGo(r.tab)} />)}
        {cast.slice().sort((a, b) => (pos[a.id]?.y || 0) - (pos[b.id]?.y || 0)).map((c) => {
          const p = pos[c.id]; if (!p) return null
          return <Char key={c.id} c={c} p={p} st={states[c.id]} bubble={bubbles[c.id]?.text} onPick={() => onPick(c.id)} />
        })}
        {night && <rect width={W} height={H} fill="#0B1230" opacity=".28" pointerEvents="none" />}
      </svg>
    </div>
  )
}

/* ── 업무 맡기기 ── */
function AssignBox({ ctx, cast }) {
  const [title, setTitle] = useState('')
  const [to, setTo] = useState('ai:auto')
  const [due, setDue] = useState('')
  const [lead, setLead] = useState('')
  const [detail, setDetail] = useState('')
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const leads = useMemo(() => ctx.data.leads.slice().sort((a, b) => a.name.localeCompare(b.name, 'ko')), [ctx.data.leads])
  const ai = to.startsWith('ai:')
  const submit = async (e) => {
    e.preventDefault()
    if (!title.trim()) return ctx.say('맡길 일을 적어 주세요')
    const l = leads.find((x) => x.name === lead.trim())
    setBusy(true)
    try {
      const j = await jobsApi.create(ctx.user, { title, detail, to, due, leadId: l?.id || null, leadName: l?.name || '' })
      setTitle(''); setDetail(''); setDue(''); setLead('')
      if (ai) {
        ctx.say(`${to === 'ai:auto' ? 'AI 알파가 나눠 맡길게요' : `${cast.find((c) => c.id === to)?.name}에게 맡겼어요`} · 회의실에 모여요`)
        callAgent('job', { id: j.id }).then((r) => { if (r?.error) ctx.say(r.error) })
      } else {
        ctx.say(`${ctx.nameOf(to)}님에게 맡겼어요`)
        callAgent('jobNotify', { id: j.id })
      }
    } catch { ctx.say('맡기지 못했어요. 네트워크를 확인해 주세요 (Firestore 규칙 게시 필요)') } finally { setBusy(false) }
  }
  return (
    <form className="office-panel o-assign" onSubmit={submit}>
      <h3>🎯 업무 맡기기</h3>
      <input className="o-inp" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="할 일 추가… 예: 상암 바디필라테스 2차 제안서 초안" />
      <div className="o-row">
        <select className="o-inp" value={to} onChange={(e) => setTo(e.target.value)} aria-label="맡을 사람">
          <optgroup label="AI 비서팀">
            <option value="ai:auto">AI 알파 (알아서 나눠 맡김)</option>
            {Object.keys(AGENT_NICK).filter((k) => k !== 'secretary').map((k) => <option key={k} value={`ai:${k}`}>AI {AGENT_NICK[k]} · {AGENT[k].n}</option>)}
          </optgroup>
          <optgroup label="팀원">{ctx.people.map((m) => <option key={m.id} value={m.id}>{m.name} · {ROLES[m.role]?.short}</option>)}</optgroup>
        </select>
        <input className="o-inp" type="date" value={due} onChange={(e) => setDue(e.target.value)} aria-label="기한" />
      </div>
      {more ? <>
        <input className="o-inp" list="o-leads" value={lead} onChange={(e) => setLead(e.target.value)} placeholder="관련 고객 (선택) — 이 고객의 기록을 근거로" />
        <datalist id="o-leads">{leads.map((l) => <option key={l.id} value={l.name} />)}</datalist>
        <textarea className="o-inp" rows={2} maxLength={1000} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="자세히 (선택)" />
      </> : <button type="button" className="office-go" onClick={() => setMore(true)}>+ 고객·자세한 내용</button>}
      <button className="office-cta" disabled={busy}>{busy ? '맡기는 중…' : ai ? '🚀 AI 팀에게 맡기기' : '👤 팀원에게 맡기기'}</button>
      {ai && <p className="o-note">AI 결과는 '검토 대기'로 남아요. 밖으로 보내거나 확정하지 않아요.</p>}
    </form>
  )
}

/* ── 업무 보드 ── */
function JobBoard({ jobs, ctx, toName, onOpen }) {
  const open = jobs.filter((j) => OPEN_JOB.includes(j.status) || j.status === 'failed')
  const done = jobs.filter((j) => j.status === 'done').length
  return (
    <section className="office-panel">
      <h3>업무 보드 <i>{open.length}</i>{done > 0 && <small className="o-done">완료 {done}</small>}</h3>
      {open.length ? (
        <ul className="o-jobs">
          {open.slice(0, 8).map((j) => (
            <li key={j.id}><button type="button" onClick={() => onOpen(j.id)}>
              <span className={`o-st st-${j.status}`}>{JOB_STATUS[j.status]?.n}</span>
              <span className="tt">{j.title}</span>
              <small>{toName(j)}</small>
            </button></li>
          ))}
        </ul>
      ) : <p className="office-empty">맡긴 업무가 없어요</p>}
    </section>
  )
}

function JobSheet({ j, ctx, toName, onClose }) {
  const [busy, setBusy] = useState(false)
  if (!j) return null
  const ai = isAiJob(j)
  const me = ctx.user.id
  const canEdit = ctx.isAdmin || j.by === me || j.to === me
  const run = async (fn, msg) => { setBusy(true); try { await fn(); if (msg) ctx.say(msg) } catch { ctx.say('바꾸지 못했어요. 다시 눌러 주세요') } finally { setBusy(false) } }
  return (
    <Sheet title={j.title} onClose={onClose} wide>
      <p className="muted small">{ctx.nameOf(j.by)} → <b>{toName(j)}</b> · {fmtAgo(j.at)}{j.due ? ` · 기한 ${j.due}` : ''}{j.leadName ? ' · ' : ''}{j.leadName && <button type="button" className="link" onClick={() => { onClose(); ctx.openLead(j.leadId) }}>{j.leadName}</button>}</p>
      <p><span className={`o-st st-${j.status}`}>{JOB_STATUS[j.status]?.n}</span>{j.engine && <span className="muted small"> · {j.engine}</span>}</p>
      {j.detail && <p className="job-detail">{j.detail}</p>}
      {j.result && <>
        <h4 className="job-h">AI 결과 (초안)</h4>
        <pre className="job-result">{j.result}</pre>
        <button type="button" className="btn-ghost sm" onClick={() => { navigator.clipboard?.writeText(j.result); ctx.say('복사했어요') }}>복사</button>
      </>}
      {j.sources?.length > 0 && <>
        <h4 className="job-h">근거로 쓴 기록</h4>
        <ol className="job-src">{j.sources.map((s) => <li key={s.n}><b>[{s.n}]</b> {s.leadName && <button type="button" className="link" onClick={() => { onClose(); ctx.openLead(s.leadId) }}>{s.leadName}</button>} <span className="muted">{s.text}</span></li>)}</ol>
      </>}
      {j.status === 'failed' && <p className="err">{j.note || 'AI가 일을 마치지 못했어요.'}</p>}
      {j.status === 'doing' && ai && <p className="muted">AI가 자리에서 작업 중이에요…</p>}
      {canEdit && (
        <div className="job-acts">
          {!ai && j.status === 'todo' && <button type="button" className="btn-ghost" disabled={busy} onClick={() => run(() => jobsApi.update(ctx.user, j, { status: 'doing' }), '시작했어요')}>시작</button>}
          {!ai && j.status !== 'done' && <button type="button" className="btn-primary" disabled={busy} onClick={() => run(() => jobsApi.update(ctx.user, j, { status: 'done', doneAt: new Date().toISOString() }), '완료했어요')}>완료</button>}
          {ai && j.status === 'review' && <button type="button" className="btn-primary" disabled={busy} onClick={() => run(async () => { await jobsApi.update(ctx.user, j, { status: 'done', reviewedBy: me }); callAgent('jobKeep', { id: j.id }) }, '완료 · Brain 지식으로 저장했어요')}>검토 완료 · 지식으로 저장</button>}
          {ai && ['review', 'failed'].includes(j.status) && <button type="button" className="btn-ghost" disabled={busy} onClick={() => run(async () => { await jobsApi.update(ctx.user, j, { status: 'todo', result: '', note: '' }); callAgent('job', { id: j.id }) }, '다시 맡겼어요')}>다시 맡기기</button>}
          {(ctx.isAdmin || j.by === me) && <button type="button" className="btn-ghost danger" disabled={busy} onClick={() => run(async () => { await jobsApi.remove(j); onClose() }, '지웠어요')}>지우기</button>}
        </div>
      )}
    </Sheet>
  )
}

/* ── 알파 Brain: 지식 현황 + 묻기 ── */
function BrainSheet({ ctx, brain, onClose }) {
  const [q, setQ] = useState('')
  const [lead, setLead] = useState('')
  const [busy, setBusy] = useState(false)
  const [ans, setAns] = useState(null)
  const leads = ctx.data.leads
  const go = async (e) => {
    e?.preventDefault(); if (!q.trim()) return
    setBusy(true); setAns(null)
    const l = leads.find((x) => x.name === lead.trim())
    const r = await brainAsk(q.trim(), l?.id || null)
    setAns(r); setBusy(false)
  }
  const sync = async () => { setBusy(true); const r = await callAgent('brainSync'); setBusy(false); ctx.say(r.offline ? r.reason : r.error ? r.error : `학습했어요 · 고객 ${r.leads}곳 · 새 지식 ${r.added}건`) }
  return (
    <Sheet title="🧠 알파 Brain — 알프스 지식창고" onClose={onClose} wide>
      <dl className="brain-stats">
        <div><dt>쌓인 지식</dt><dd className="num">{brain?.chunks ?? 0}<small>건</small></dd></div>
        <div><dt>학습한 고객</dt><dd className="num">{brain?.customers ?? 0}<small>곳</small></dd></div>
        <div><dt>찾는 방식</dt><dd>{brain?.embed || '—'}</dd></div>
        <div><dt>마지막 학습</dt><dd>{brain?.at ? fmtAgo(brain.at) : '아직'}</dd></div>
      </dl>
      <p className="muted small">통화·미팅·상담기록·댓글·팀회의록·검토 끝난 AI 결과가 30분마다 지식으로 쌓이고, 고객마다 '학습 프로필'(원하는 것·걱정·성향·구매 패턴·다음 행동)을 다시 정리해요. 상담기록을 저장하면 그 고객은 바로 다시 학습해요. 기존 기록은 바꾸지 않아요.</p>
      <form className="brain-ask" onSubmit={go}>
        <textarea className="inp memo" rows={2} maxLength={500} value={q} onChange={(e) => setQ(e.target.value)} placeholder="예: 가격 부담을 말한 고객들은 어떻게 설득했어? / 이번 주 다시 연락할 만한 곳은?" />
        <input className="inp" list="b-leads" value={lead} onChange={(e) => setLead(e.target.value)} placeholder="특정 고객만 (선택)" />
        <datalist id="b-leads">{leads.map((l) => <option key={l.id} value={l.name} />)}</datalist>
        <button className="btn-primary" disabled={busy}>{busy ? '알파가 찾는 중…' : 'AI 알파에게 묻기'}</button>
      </form>
      {ans && (ans.offline || ans.error ? <p className="hint warn-hint">{ans.reason || ans.error}</p> : <div className="brain-ans">
        <pre>{ans.answer}</pre>
        {ans.sources?.length > 0 && <ol className="job-src">{ans.sources.map((s) => <li key={s.n}><b>[{s.n}]</b> {s.leadName && <button type="button" className="link" onClick={() => { onClose(); ctx.openLead(s.leadId) }}>{s.leadName}</button>} <span className="muted">{s.text}</span></li>)}</ol>}
        <p className="muted small">{ans.engine}</p>
      </div>)}
      {ctx.isAdmin && <button type="button" className="btn-ghost" disabled={busy} onClick={sync}>지금 학습시키기 (바뀐 고객 40곳까지)</button>}
    </Sheet>
  )
}

/* ── 방: 바닥 + 뒷벽(창문) + 문패 ── */
function Sign({ r, count, onGo }) {
  return (
    <g className="room-sign" onClick={onGo}>
      <g className="sign">
        <rect x={r.x + r.w / 2 - (r.n.length * 7.5 + 14)} y={r.y + 56} width={r.n.length * 15 + 28} height="22" rx="4" fill="#2B1D14" opacity=".88" />
        <text x={r.x + r.w / 2} y={r.y + 71.5} textAnchor="middle" className="sign-t">{r.n}</text>
        {count > 0 && <g><circle cx={r.x + r.w / 2 + r.n.length * 7.5 + 16} cy={r.y + 58} r="10" fill="#EF4444" /><text x={r.x + r.w / 2 + r.n.length * 7.5 + 16} y={r.y + 62} textAnchor="middle" className="badge-t">{count > 99 ? '99+' : count}</text></g>}
      </g>
    </g>
  )
}

function Room({ r, onGo }) {
  const top = r.y === 0
  return (
    <g className="room" onClick={onGo} role="link" aria-label={`${r.n} 들어가기`}>
      <rect x={r.x + 3} y={r.y + 3} width={r.w - 6} height={r.h - 6} fill={r.floor} />
      <rect x={r.x + 3} y={r.y + 3} width={r.w - 6} height={r.h - 6} fill={`url(#${r.tile ? 'tl' : 'pl'})`} />
      {/* 뒷벽 (입체감: 벽면 + 아래 그림자) */}
      <rect x={r.x + 3} y={r.y + 3} width={r.w - 6} height="44" fill={top ? '#F4E9D8' : '#EADCC6'} />
      <rect x={r.x + 3} y={r.y + 45} width={r.w - 6} height="5" fill="#B89B7A" />
      <rect x={r.x + 3} y={r.y + 50} width={r.w - 6} height="4" fill="rgba(0,0,0,.08)" />
      {top && Array.from({ length: Math.floor((r.w - 30) / 46) }, (_, i) => (
        <g key={i}><rect x={r.x + 16 + i * 46} y={r.y + 9} width="38" height="30" fill="#F7C9D2" stroke="#9C8468" strokeWidth="2" /><rect x={r.x + 16 + i * 46} y={r.y + 27} width="38" height="12" fill="#E9A8C0" opacity=".7" /><rect x={r.x + 34 + i * 46} y={r.y + 9} width="2" height="30" fill="#9C8468" /></g>
      ))}
      <rect x={r.x + 1.5} y={r.y + 1.5} width={r.w - 3} height={r.h - 3} fill="none" stroke="#5B4636" strokeWidth="5" />
      {/* 문 */}
      {r.y + r.h < H && <rect x={r.x + r.w / 2 - 22} y={r.y + r.h - 5} width="44" height="8" fill={r.floor} />}
    </g>
  )
}

/* ── 가구 (픽셀 느낌) ── */
const Desk = ({ x, y, w = 64, mon = 1, c = '#8B5A33' }) => (
  <g pointerEvents="none">
    <rect x={x} y={y + 22} width={w} height="6" fill="rgba(0,0,0,.15)" />
    <rect x={x} y={y} width={w} height="22" fill={c} /><rect x={x} y={y} width={w} height="4" fill="#A9744A" /><rect x={x} y={y + 22} width={w} height="6" fill="#6B4226" />
    {Array.from({ length: mon }, (_, i) => { const mx = x + 8 + i * ((w - 16) / mon); return <g key={i}><rect x={mx} y={y - 16} width={(w - 16) / mon - 4} height="16" fill="#1F2937" /><rect x={mx + 2} y={y - 14} width={(w - 16) / mon - 8} height="11" fill="#38BDF8" opacity=".85" /><rect x={mx + ((w - 16) / mon - 4) / 2 - 2} y={y} width="4" height="3" fill="#111" /></g> })}
  </g>
)
const Plant = ({ x, y, s = 1 }) => (
  <g pointerEvents="none" transform={`translate(${x} ${y}) scale(${s})`}>
    <rect x="-8" y="6" width="16" height="12" fill="#A0522D" /><rect x="-8" y="6" width="16" height="3" fill="#C06A3A" />
    <circle cx="0" cy="0" r="10" fill="#2F855A" /><circle cx="-7" cy="-4" r="7" fill="#38A169" /><circle cx="7" cy="-5" r="7" fill="#48BB78" /><circle cx="0" cy="-10" r="6" fill="#68D391" />
  </g>
)
const Shelf = ({ x, y, w = 60 }) => (
  <g pointerEvents="none">
    <rect x={x} y={y} width={w} height="40" fill="#7A4B2A" />
    {[0, 1, 2].map((row) => <g key={row}><rect x={x + 3} y={y + 3 + row * 12} width={w - 6} height="10" fill="#5A3519" />{Array.from({ length: Math.floor((w - 8) / 6) }, (_, i) => <rect key={i} x={x + 5 + i * 6} y={y + 4 + row * 12} width="4" height="9" fill={['#E53E3E', '#3182CE', '#D69E2E', '#38A169', '#805AD5'][(i + row) % 5]} />)}</g>)}
  </g>
)
const Box = ({ x, y }) => <g pointerEvents="none"><rect x={x} y={y} width="22" height="18" fill="#C9965B" /><rect x={x} y={y} width="22" height="4" fill="#DDB07A" /><rect x={x + 9} y={y} width="4" height="18" fill="#B07D45" /></g>
const Bottle = ({ x, y }) => <g pointerEvents="none"><rect x={x} y={y + 4} width="8" height="14" rx="2" fill="#E2F3FB" stroke="#7FB3CC" /><rect x={x + 2} y={y} width="4" height="5" fill="#2B6CB0" /></g>
const Sofa = ({ x, y, w = 90, c = '#6B7AA1' }) => <g pointerEvents="none"><rect x={x} y={y} width={w} height="14" fill={c} /><rect x={x} y={y + 12} width={w} height="18" fill={c} opacity=".85" /><rect x={x - 6} y={y + 4} width="8" height="26" fill={c} /><rect x={x + w - 2} y={y + 4} width="8" height="26" fill={c} /></g>
const Board = ({ x, y, w = 70, t }) => (
  <g pointerEvents="none"><rect x={x} y={y} width={w} height="34" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="2" />{t === 'chart' ? <>{[10, 18, 13, 24, 20].map((h, i) => <rect key={i} x={x + 8 + i * 11} y={y + 30 - h} width="7" height={h} fill={['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'][i]} />)}</> : t === 'cal' ? <>{Array.from({ length: 14 }, (_, i) => <rect key={i} x={x + 5 + (i % 7) * 9} y={y + 6 + Math.floor(i / 7) * 12} width="7" height="9" fill={i === 9 ? '#F87171' : '#E2E8F0'} />)}</> : <><circle cx={x + 18} cy={y + 17} r="11" fill="#60A5FA" /><path d={`M${x + 18} ${y + 17} L${x + 18} ${y + 6} A11 11 0 0 1 ${x + 28} ${y + 21} Z`} fill="#F472B6" /><rect x={x + 36} y={y + 8} width="26" height="3" fill="#CBD5E1" /><rect x={x + 36} y={y + 15} width="22" height="3" fill="#CBD5E1" /><rect x={x + 36} y={y + 22} width="18" height="3" fill="#CBD5E1" /></>}</g>
)

function Furniture() {
  return (
    <g>
      {/* 대표실 */}
      <Shelf x={14} y={88} w={48} /><Desk x={40} y={130} w={150} mon={2} c="#7B4A2B" /><Plant x={204} y={100} /><Board x={150} y={86} w={64} t="chart" />
      {/* 팀회의실 */}
      <Board x={262} y={10} w={80} t="pie" /><Board x={388} y={10} w={80} t="cal" />
      <ellipse cx="365" cy="150" rx="74" ry="40" fill="rgba(0,0,0,.12)" /><ellipse cx="365" cy="144" rx="74" ry="40" fill="#F3E3C3" stroke="#A47E52" strokeWidth="4" /><Plant x={365} y={140} s={0.8} />
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={340 + (i % 3) * 18} y={i < 3 ? 120 : 160} width="10" height="7" fill="#FFFFFF" opacity=".9" pointerEvents="none" />)}
      <Plant x={248} y={236} s={0.9} /><Plant x={482} y={236} s={0.9} />
      {/* 기획부 — 스튜디오 */}
      <Desk x={524} y={126} w={70} mon={2} c="#5B6B7A" /><Desk x={632} y={126} w={70} mon={2} c="#5B6B7A" />
      <g pointerEvents="none"><rect x={688} y={200} width="6" height="34" fill="#334155" /><rect x={676} y={190} width="30" height="18" fill="#111827" /><circle cx={691} cy={199} r="6" fill="#64748B" /><rect x={514} y={200} width="40" height="30" fill="#FDE68A" stroke="#D97706" strokeWidth="2" /><text x={534} y={220} textAnchor="middle" fontSize="11" fill="#92400E">▶</text></g>
      <Plant x={716} y={96} s={0.8} />
      {/* AI 라운지 */}
      <Desk x={796} y={118} w={100} mon={3} c="#4C1D95" /><Sofa x={772} y={196} w={66} c="#8B7FC7" /><Sofa x={866} y={196} w={66} c="#8B7FC7" /><Plant x={944} y={100} s={0.8} />
      <g pointerEvents="none"><rect x={744} y={76} width="22" height="34" fill="#E5E7EB" /><rect x={747} y={80} width="16" height="8" fill="#93C5FD" /><circle cx={755} cy={98} r="4" fill="#60A5FA" /></g>
      {/* 영업부 — 4구역 */}
      {[[40, 360], [134, 360], [256, 360], [350, 360], [40, 520], [134, 520], [256, 520], [350, 520]].map(([x, y], i) => <Desk key={i} x={x} y={y} w={66} mon={2} />)}
      <Plant x={444} y={296} /><Plant x={16} y={296} /><Shelf x={190} y={278} w={70} />
      <g pointerEvents="none"><rect x={300} y={278} width="40" height="30" fill="#E5E7EB" stroke="#9CA3AF" /><rect x={304} y={282} width="32" height="6" fill="#4B5563" /><rect x={350} y={280} width="18" height="28" fill="#94A3B8" /></g>
      {/* 물류부 — 선반·박스·미네랄 병 */}
      {[[480, 280], [560, 280], [640, 280]].map(([x, y], i) => <g key={i} pointerEvents="none"><rect x={x} y={y} width="54" height="70" fill="#64748B" /><rect x={x} y={y + 22} width="54" height="3" fill="#475569" /><rect x={x} y={y + 46} width="54" height="3" fill="#475569" />{[0, 1, 2, 3, 4].map((j) => <Bottle key={j} x={x + 3 + j * 10} y={y + 3} />)}{[0, 1, 2, 3, 4].map((j) => <Bottle key={`b${j}`} x={x + 3 + j * 10} y={y + 27} />)}</g>)}
      {[[490, 400], [514, 400], [490, 382], [600, 420], [624, 420], [612, 402], [660, 400]].map(([x, y], i) => <Box key={i} x={x} y={y} />)}
      <Desk x={508} y={508} w={150} mon={1} c="#6B7280" />
      <g pointerEvents="none"><rect x={474} y={470} width="30" height="18" fill="#9CA3AF" /><circle cx={480} cy={490} r="4" fill="#374151" /><circle cx={498} cy={490} r="4" fill="#374151" /></g>
      {/* 경영지원 */}
      <Desk x={730} y={356} w={70} mon={2} c="#7C5A3A" /><Desk x={846} y={356} w={70} mon={2} c="#7C5A3A" /><Desk x={730} y={508} w={70} mon={1} c="#7C5A3A" /><Desk x={846} y={508} w={70} mon={1} c="#7C5A3A" />
      <Board x={720} y={282} w={70} t="chart" /><Board x={860} y={282} w={70} t="cal" /><Shelf x={800} y={282} w={52} /><Plant x={944} y={620} s={0.9} /><Plant x={716} y={620} s={0.9} />
    </g>
  )
}

/* ── 캐릭터 (픽셀 스프라이트) ── */
function Char({ c, p, st, bubble, picked, onPick }) {
  const s = 3 // 한 픽셀 크기
  const px = (x, y, w, h, fill, o) => <rect x={x * s - 12} y={y * s - 48} width={w * s} height={h * s} fill={fill} opacity={o} />
  const skin = '#F5C9A0'
  return (
    <g className={`char ${p.walk ? 'walking' : ''} st-${st} ${picked ? 'picked' : ''}`} style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={(e) => { e.stopPropagation(); onPick() }}>
      <ellipse cx="0" cy="0" rx="11" ry="4" fill="rgba(0,0,0,.25)" />
      <g className="body" style={{ transform: `scaleX(${p.f})` }}>
        {/* 다리 */}
        {px(1, 13, 3, 3, '#1F2937')}{px(4, 13, 3, 3, '#1F2937')}
        {c.ai ? <>
          {/* AI: 금속 몸 + 빛나는 얼굴 화면 + 안테나 */}
          {px(0, 7, 8, 6, '#CBD5E1')}{px(1, 8, 6, 3, c.color)}{px(-1, 8, 1, 4, '#94A3B8')}{px(8, 8, 1, 4, '#94A3B8')}
          {px(0, 1, 8, 6, '#E2E8F0')}{px(1, 2, 6, 4, '#0F172A')}{px(2, 3, 1, 2, c.color)}{px(5, 3, 1, 2, c.color)}
          {px(3.5, -1, 1, 2, '#64748B')}{px(3, -2, 2, 1, c.color)}
        </> : <>
          {/* 사람: 셔츠 + 얼굴 + 머리 */}
          {px(0, 7, 8, 6, c.color)}{px(3, 7, 2, 2, '#F8FAFC', 0.9)}{px(-1, 8, 1, 4, skin)}{px(8, 8, 1, 4, skin)}
          {px(1, 2, 6, 5, skin)}{px(2, 4, 1, 1, '#1F2937')}{px(5, 4, 1, 1, '#1F2937')}
          {px(0, 0, 8, 3, c.hair)}{px(0, 2, 1, c.long ? 6 : 3, c.hair)}{px(7, 2, 1, c.long ? 6 : 3, c.hair)}
        </>}
      </g>
      {st === 'working' && <g className="typing"><rect x="10" y="-58" width="22" height="12" rx="6" fill="#22C55E" /><circle cx="15" cy="-52" r="1.6" fill="#fff" /><circle cx="21" cy="-52" r="1.6" fill="#fff" /><circle cx="27" cy="-52" r="1.6" fill="#fff" /></g>}
      {st === 'off' && <text x="12" y="-50" className="zzz">z z</text>}
      <g className="tag">
        <rect x={-(c.name.length * 6 + 10)} y="6" width={c.name.length * 12 + 20} height="16" rx="3" fill={c.ai ? '#2E1065' : '#1F2937'} opacity=".9" />
        {c.ai && <circle cx={-(c.name.length * 6 + 2)} cy="14" r="3" fill={st === 'working' ? '#22C55E' : st === 'off' ? '#94A3B8' : '#FACC15'} />}
        <text x={c.ai ? 4 : 0} y="18" textAnchor="middle" className="tag-t">{c.name}</text>
      </g>
      {bubble && (
        <g className="bubble">
          <rect x={-(Math.min(bubble.length, 18) * 6.5 + 10)} y="-82" width={Math.min(bubble.length, 18) * 13 + 20} height="24" rx="6" fill="#FFFFFF" stroke="#1F2937" strokeWidth="2" />
          <path d="M-5 -59 L0 -52 L5 -59 Z" fill="#FFFFFF" stroke="#1F2937" strokeWidth="2" /><rect x="-5" y="-61" width="10" height="3" fill="#fff" />
          <text x="0" y="-65" textAnchor="middle" className="bubble-t">{bubble.length > 18 ? `${bubble.slice(0, 17)}…` : bubble}</text>
        </g>
      )}
    </g>
  )
}

/* ── 캐릭터 상세 카드 ── */
function Card({ c, ctx, live, tasks, today, jobs = [], onClose }) {
  if (!c) return null
  if (c.ai) {
    const s = live[c.ai] || {}
    const d = DEPTS.find((x) => x.agent === c.ai)
    return (
      <div className="office-card" role="dialog" aria-label={c.name}>
        <button type="button" className="x" onClick={onClose} aria-label="닫기">×</button>
        <p className="oc-k" style={{ color: c.color }}>AI 비서팀 · {d?.n}</p>
        <h4>{c.name} <small>{AGENT[c.ai].n} 에이전트</small></h4>
        <p className="oc-st"><i className={`dot st-${s.st}`} />{s.st === 'working' ? '작업 중' : s.st === 'off' ? '꺼짐' : '대기 중'} · {s.line}</p>
        <p className="oc-d">{AGENT[c.ai].does}</p>
        {s.last && <p className="oc-d muted">최근 {fmtAgo(s.last.at)} · {s.last.title}</p>}
        {jobs.filter((j) => isAiJob(j) && jobAgent(j) === c.ai && OPEN_JOB.includes(j.status)).slice(0, 3).map((j) => <p key={j.id} className="oc-d">· {JOB_STATUS[j.status].n} · {j.title}</p>)}
        <div className="oc-b"><button type="button" onClick={() => ctx.go(d?.k || 'agents')}>{d?.n}로 가기</button><button type="button" onClick={() => ctx.go('agents')}>한 일 보기</button></div>
      </div>
    )
  }
  const m = c.m
  const mine = tasks.filter((t) => isMine(t, m.id) && t.day <= today && !t.done)
  const own = ctx.data.leads.filter((l) => [l.tmId, l.salesId, l.salesId2, l.leadId, l.managerId].includes(m.id)).length
  const last = ctx.data.activity.find((a) => a.by === m.id)
  const room = ROOMS.find((r) => r.k === c.room)
  return (
    <div className="office-card" role="dialog" aria-label={m.name}>
      <button type="button" className="x" onClick={onClose} aria-label="닫기">×</button>
      <p className="oc-k">{room?.n}{m.title ? ` · ${m.title}` : ''}{m.freelance ? ' · 프리랜서' : ''}</p>
      <h4>{m.name} <small>{ROLES[m.role]?.n}</small></h4>
      <p className="oc-st">오늘 할 일 <b>{mine.length}</b>건 · 맡은 업무 <b>{jobs.filter((j) => j.to === m.id && ['todo', 'doing'].includes(j.status)).length}</b>건 · 담당 고객 <b>{own}</b>곳</p>
      {last && <p className="oc-d">최근 {fmtAgo(last.at)} · {last.leadName} {KIND[last.type] || ''}{last.text ? ` — ${last.text}` : ''}</p>}
      <div className="oc-b"><button type="button" onClick={() => ctx.go(room?.tab || 'ceo')}>{room?.n}로 가기</button>{mine[0]?.lead && <button type="button" onClick={() => ctx.openLead(mine[0].lead.id)}>첫 할 일 열기</button>}</div>
    </div>
  )
}
