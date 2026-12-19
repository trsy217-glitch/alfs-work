// 영업부 전달 — 업무일지 ① 고객에서 미팅을 잡으면 영업부(영업·영업팀장) 모두에게 전달, 각자 '확인' 체크
//   leads/{id}.handoff = { at(미팅 일정), by, byName, text, date(일지 날짜), createdAt, acks: { uid: 확인한 때 } }
import { addDays } from './time.js'

export const SALES_ROLES = ['sales', 'lead']
export const salesTeam = (members = []) => members.filter((m) => SALES_ROLES.includes(m.role) && m.active !== false)

/** 전달 목록 — 아직 다 확인 안 된 것 + 최근 14일, 미팅 가까운 순 */
export function handoffs(leads = [], members = [], today, days = 14) {
  const team = salesTeam(members)
  const from = addDays(today, -days)
  return leads.filter((l) => l.handoff?.createdAt).map((l) => {
    const h = l.handoff
    const acks = team.map((m) => ({ id: m.id, name: m.name, at: h.acks?.[m.id] || null }))
    return { leadId: l.id, leadName: l.name, stage: l.stage, salesId: l.salesId || null, ...h, acks, done: acks.length > 0 && acks.every((a) => a.at) }
  }).filter((h) => !h.done || String(h.createdAt).slice(0, 10) >= from)
    .sort((a, b) => Number(a.done) - Number(b.done) || String(a.at || '9').localeCompare(String(b.at || '9')))
}
/** 내가 아직 확인 안 한 전달 수 (영업부만) */
export const pendingFor = (list, uid) => list.filter((h) => h.acks.some((a) => a.id === uid && !a.at)).length

/** 미팅 예약 한 번에 — 고객 카드(BookSheet)든 업무일지(📅 미팅 잡기)든 같은 값으로
 *  고객 카드의 미팅 일정(appt) + [영업부 전달] 보드(handoff) + 일정 탭 캘린더(appt)를 함께 만듭니다.
 *  텔레그램 알림(notify · booking)도 이 결과를 보고 판단하므로 호출 쪽은 selfOnly 일 때만 알림을 불러요. */
export function bookingFields({ l, user, me, at, place = '', salesId, salesId2, text = '', date = '', now = new Date().toISOString() }) {
  const team = (salesId === undefined ? salesOfLead(l) : [salesId, salesId2]).filter(Boolean)
  const selfOnly = team.length === 1 && team[0] === user.id
  const acks = SALES_ROLES.includes(me?.role) ? { [user.id]: now } : {}
  const handoff = { at, by: user.id, byName: me?.name || '', text: String(text || '').trim().slice(0, 300), date, createdAt: now, acks }
  const patch = {
    appt: { at, place: String(place || '').trim(), reminded: false }, apptAck: selfOnly,
    nextCall: null, prep: null,
    stage: ['new', 'called', 'met', 'hold', 'undecided'].includes(l.stage) ? 'booked' : l.stage,
    handoff,
  }
  if (salesId !== undefined) { patch.salesId = salesId || null; patch.salesId2 = salesId2 || null }
  return { patch, handoff, selfOnly, team }
}
const salesOfLead = (l) => [l.salesId, l.salesId2].filter(Boolean)
