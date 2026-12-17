// 한눈에 보기 — 전체 흐름(고객 단계) · 오늘 · 사람별 · 재고·돈 · AI 를 한 장에
import { addDays } from './time.js'
import { stockLevels } from './stock.js'
import { buildTasks, isMine } from './work.js'

// 흐름: TM 발굴 → 미팅 → 협의 → 예비샵 → 파트너샵  (+ 보류 · 거절)
export const FLOW = [
  { k: 'scout', n: '발굴 (TM)', st: ['new', 'called'], tab: 'scout' },
  { k: 'meet', n: '미팅', st: ['booked', 'met'], tab: 'sales' },
  { k: 'nego', n: '협의', st: ['nego'], tab: 'sales' },
  { k: 'trial', n: '예비샵', st: ['trial'], tab: 'trial' },
  { k: 'won', n: '파트너샵', st: ['won'], tab: 'partners' },
]
export const SIDE_FLOW = [
  { k: 'hold', n: '보류', st: ['hold', 'undecided'], tab: 'scout' },
  { k: 'lost', n: '거절', st: ['lost'], tab: 'scout' },
]

const day = (s) => String(s || '').slice(0, 10)

export function overview({ leads = [], activity = [], events = [], stock = [], journals = [], jobs = [], members = [] }, today, safety = 10) {
  const cnt = (st) => leads.filter((l) => st.includes(l.stage)).length
  const flow = FLOW.map((f) => ({ ...f, n2: cnt(f.st) }))
  const side = SIDE_FLOW.map((f) => ({ ...f, n2: cnt(f.st) }))
  const month = today.slice(0, 7)
  const actsToday = activity.filter((a) => day(a.at) === today)
  const tasks = buildTasks(leads, events)
  const kpi = {
    calls: actsToday.filter((a) => a.type === 'call').length,
    meetings: tasks.filter((t) => t.day === today && t.type === 'meet').length,
    newLeads: leads.filter((l) => day(l.createdAt) === today).length,
    wonMonth: leads.filter((l) => l.stage === 'won' && String(l.contract?.date || '').startsWith(month)).length,
    late: tasks.filter((t) => !t.done && t.day < today).length,
  }
  // 사람별 오늘
  const y = addDays(today, -1)
  const people = members.filter((m) => m.active !== false).map((m) => {
    const mine = tasks.filter((t) => isMine(t, m.id) && !t.done)
    return {
      id: m.id, name: m.name, role: m.role,
      today: mine.filter((t) => t.day === today).length,
      late: mine.filter((t) => t.day < today).length,
      did: actsToday.filter((a) => a.by === m.id).length,
      jobs: jobs.filter((j) => j.to === m.id && ['todo', 'doing'].includes(j.status)).length,
      journal: journals.some((j) => j.uid === m.id && j.date === today) ? 'today' : journals.some((j) => j.uid === m.id && j.date === y) ? 'yesterday' : '',
    }
  })
  // 재고 · 미결제
  const levels = stockLevels(stock)
  const sum = (a) => a.reduce((n, s) => n + (Number(s.amount) || 0), 0)
  const unpaidOut = stock.filter((s) => s.kind === 'out' && s.paid === false)
  const unpaidIn = stock.filter((s) => s.kind === 'in' && s.paid === false)
  const money = { receive: sum(unpaidOut), receiveN: unpaidOut.length, pay: sum(unpaidIn), payN: unpaidIn.length }
  const outMonth = stock.filter((s) => s.kind === 'out' && String(s.date).startsWith(month))
  money.salesMonth = sum(outMonth); money.qtyMonth = outMonth.reduce((n, s) => n + (Number(s.qty) || 0), 0)
  // 멈춘 고객 (7일 넘게 기록 없음, 진행 중)
  const openSt = ['new', 'called', 'booked', 'met', 'nego', 'trial']
  const stale = leads.filter((l) => openSt.includes(l.stage) && day(l.lastAt || l.updatedAt || l.createdAt) && day(l.lastAt || l.updatedAt || l.createdAt) <= addDays(today, -7)).length
  return { flow, side, kpi, people, levels: levels.map((x) => ({ ...x, low: x.left < safety })), money, stale, total: leads.length }
}
