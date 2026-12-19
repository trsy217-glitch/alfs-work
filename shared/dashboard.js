// 대시보드 — 기간별 고객 흐름 · 사람별 · 매출·매입·비용·결제 · 재고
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
// 기록 시각(UTC ISO) → 한국 날짜
const kday = (s) => { const t = String(s || ''); return /Z$|[+-]\d\d:\d\d$/.test(t) ? new Date(Date.parse(t) + 9 * 3600e3).toISOString().slice(0, 10) : t.slice(0, 10) }

// 기간: 어제 · 오늘 · 내일 · 지난주 · 이번주 · 다음주 (주 = 월~일)
export const PERIODS = [
  { k: 'yesterday', n: '어제' }, { k: 'today', n: '오늘' }, { k: 'tomorrow', n: '내일' },
  { k: 'lastweek', n: '지난주' }, { k: 'week', n: '이번주' }, { k: 'nextweek', n: '다음주' },
]
export function periodRange(k, today) {
  const mon = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  const r = {
    yesterday: [addDays(today, -1), addDays(today, -1)], today: [today, today], tomorrow: [addDays(today, 1), addDays(today, 1)],
    lastweek: [addDays(mon, -7), addDays(mon, -1)], week: [mon, addDays(mon, 6)], nextweek: [addDays(mon, 7), addDays(mon, 13)],
  }[k] || [today, today]
  return { from: r[0], to: r[1] }
}

export function overview({ leads = [], activity = [], events = [], stock = [], expenses = [], jobs = [], members = [] }, today, safety = 10, range = { from: today, to: today }) {
  const inR = (d) => d && d >= range.from && d <= range.to
  const cnt = (st) => leads.filter((l) => st.includes(l.stage)).length
  const flow = FLOW.map((f) => ({ ...f, n2: cnt(f.st) }))
  const side = SIDE_FLOW.map((f) => ({ ...f, n2: cnt(f.st) }))
  const acts = activity.filter((a) => inR(kday(a.at)))
  const tasks = buildTasks(leads, events)
  const kpi = {
    calls: acts.filter((a) => a.type === 'call').length,
    meetings: tasks.filter((t) => inR(t.day) && t.type === 'meet').length,
    newLeads: leads.filter((l) => inR(kday(l.createdAt))).length,
    won: leads.filter((l) => l.stage === 'won' && inR(day(l.contract?.date))).length,
    late: tasks.filter((t) => !t.done && t.day < today).length,
  }
  // 사람별 (기간 안의 할 일 · 기록, 밀린 일은 오늘 기준)
  const people = members.filter((m) => m.active !== false).map((m) => {
    const mine = tasks.filter((t) => isMine(t, m.id) && !t.done)
    return {
      id: m.id, name: m.name, role: m.role,
      todo: mine.filter((t) => inR(t.day)).length,
      late: mine.filter((t) => t.day < today).length,
      did: acts.filter((a) => a.by === m.id).length,
      jobs: jobs.filter((j) => j.to === m.id && ['todo', 'doing'].includes(j.status)).length,
    }
  })
  // 재고 · 매출 · 매입 · 비용 · 결제 (기간)
  const levels = stockLevels(stock)
  const sum = (a) => a.reduce((n, s) => n + (Number(s.amount) || 0), 0)
  const outR = stock.filter((s) => s.kind === 'out' && inR(day(s.date)))
  const inRows = stock.filter((s) => s.kind === 'in' && inR(day(s.date)))
  const exp = expenses.filter((e) => e.status !== 'rejected' && inR(day(e.date)))
  const money = {
    sales: sum(outR), salesN: outR.length, qty: outR.reduce((n, s) => n + (Number(s.qty) || 0), 0),
    buy: sum(inRows), buyN: inRows.length,
    cost: sum(exp), costN: exp.length, costWait: sum(exp.filter((e) => e.status === 'pending')),
    paid: sum(outR.filter((s) => s.paid)), paidN: outR.filter((s) => s.paid).length,
    unpaid: sum(outR.filter((s) => !s.paid)), unpaidN: outR.filter((s) => !s.paid).length,
    receiveAll: sum(stock.filter((s) => s.kind === 'out' && !s.paid)),
  }
  // 멈춘 고객 (7일 넘게 기록 없음, 진행 중)
  const openSt = ['new', 'called', 'booked', 'met', 'nego', 'trial']
  const last = (l) => kday(l.lastAt || l.updatedAt || l.createdAt)
  const stale = leads.filter((l) => openSt.includes(l.stage) && last(l) && last(l) <= addDays(today, -7)).length
  return { flow, side, kpi, people, levels: levels.map((x) => ({ ...x, low: x.left < safety })), money, stale, total: leads.length }
}
