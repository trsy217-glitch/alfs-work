// AI 비서팀 — 매일 담당자 텔레그램에 붙여 보내는 '바뀐 내용' 묶음
//   1) 내 고객 · 오늘 바뀐 내용 (다른 팀원·AI 가 남긴 기록)
//   2) 미네랄 재고 변동 (내가 담당이거나 적은 입고·출고 · 결제 바뀜) + 지금 남은 재고
//   3) 예비샵 체크 (팀장: 1~7일차 카카오·전화 체크, 7일 지나면 마무리 안내)
import { STAGE, TRIAL_DAYS, TRIAL_TYPE, trialDay, trialDue, salesOf } from './constants.js'
import { STOCK_KIND, stockLevels } from './stock.js'

const ACT_N = {
  create: '고객 등록', call: '통화', book: '미팅 예약', ack: '예약 확인', meet: '미팅 결과', contract: '계약', manage: '샵 관리', order: '주문',
  note: '메모', tg: '텔레그램 메모', check: '완료 체크', stage: '단계 변경', assign: '담당 변경', trial: '예비샵 지정', trialcheck: '예비샵 체크', trialend: '예비샵 마무리', comment: '댓글',
}
const n = (v) => (Number(v) || 0).toLocaleString('ko-KR')
const nameOf = (members, id) => members.find((m) => m.id === id)?.name || (id === 'agent' ? 'AI 비서' : '')
const dutyOf = (l) => [l.tmId, ...salesOf(l), l.leadId, l.managerId].filter(Boolean)

/** 오늘(KST) 시작 시각 ISO */
export const dayStartIso = (date) => new Date(Date.parse(`${date}T00:00:00+09:00`)).toISOString()

/** 오늘 바뀐 미네랄 재고 (새로 적은 것 + 오늘 결제로 바뀐 것) */
export function stockChangesToday(stock = [], date) {
  const start = dayStartIso(date)
  return stock.filter((e) => (e.createdAt || '') >= start || e.paidAt === date)
    .map((e) => ({ ...e, fresh: (e.createdAt || '') >= start }))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
}

export function stockLine(e, members) {
  const who = nameOf(members, e.by)
  return `${STOCK_KIND[e.kind] || e.kind} ${n(e.qty)}개 · ${e.item}${e.party ? ` · ${e.party}` : ''} · ${e.paid ? '결제 완료' : '미결제'}${e.fresh ? '' : ' (오늘 결제 처리)'}${who ? ` · 담당 ${who}` : ''}`
}

/** 팀장이 볼 예비샵 체크 목록 */
export function trialItems(leads = [], today, uid, all = false) {
  const mine = leads.filter((l) => l.stage === 'trial' && (all || l.leadId === uid))
  return mine.map((l) => {
    const d = trialDay(l, today), due = trialDue(l, today)
    const type = TRIAL_TYPE[l.trial?.type]?.n || '체험'
    if (d > TRIAL_DAYS) return `${l.name} · ${type} ${TRIAL_DAYS}일 끝 — 파트너샵 또는 미결로 마무리해 주세요`
    if (!due.length) return null
    const today_ = due.includes(d) ? `${d}일차 체크` : ''
    const missed = due.filter((x) => x !== d)
    return `${l.name} · ${type} ${d}일차 — ${[today_, missed.length ? `빠진 날 ${missed.join('·')}일차` : ''].filter(Boolean).join(' · ')} (카카오 채널·전화)`
  }).filter(Boolean)
}

/**
 * 한 사람에게 붙일 섹션들. data = { leads, members, activityToday, stock }
 * kind = 'morning' 이면 예비샵 체크만, 'evening' 이면 바뀐 내용 전부
 */
export function changesFor(member, data, today, kind = 'evening') {
  const { leads = [], members = [], activityToday = [], stock = [] } = data
  const uid = member.id, admin = member.role === 'admin'
  const sections = []

  const trials = trialItems(leads, today, uid, admin)
  if (trials.length) sections.push({ h: `예비샵 체크 ${trials.length}곳`, items: trials })
  if (kind !== 'evening') return sections

  if (!admin) {
    const leadMap = Object.fromEntries(leads.map((l) => [l.id, l]))
    const changed = activityToday.filter((a) => a.by !== uid && leadMap[a.leadId] && dutyOf(leadMap[a.leadId]).includes(uid))
    if (changed.length) {
      sections.push({ h: `내 고객 · 오늘 바뀐 내용 ${changed.length}건`, items: changed.slice(0, 10).map((a) => {
        const l = leadMap[a.leadId]
        return `${ACT_N[a.type] || a.type} · ${a.leadName || l.name}${a.text ? ` — ${String(a.text).slice(0, 40)}` : ''} (${nameOf(members, a.by)}) · 지금 ${STAGE[l.stage]?.n || ''}`
      }) })
    }
  }

  const today_ = stockChangesToday(stock, today).filter((e) => admin || e.by === uid || e.createdBy === uid)
  if (today_.length) {
    const levels = stockLevels(stock)
    sections.push({ h: `미네랄 재고 변동 ${today_.length}건`, items: [
      ...today_.slice(0, 12).map((e) => stockLine(e, members)),
      ...levels.map((l) => `지금 재고 · ${l.item} ${n(l.left)}개`),
    ] })
  }
  return sections
}
