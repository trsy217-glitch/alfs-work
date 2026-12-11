// 알프스 조직 — 부서·담당 역할·에이전트 (기획서 2·3장)
import { OPEN_STAGES } from '../shared/constants.js'
import { daysBetween, fmtWhen, kst } from '../shared/time.js'

export const DEPTS = [
  { k: 'ceo', n: '대표실', sub: '총괄·직원·승인', roles: ['admin'], agent: 'secretary' },
  { k: 'scout', n: '고객발굴팀', sub: '전화 발굴 → 미팅 예약', roles: ['tm'], agent: 'scout' },
  { k: 'sales', n: '영업팀', sub: '대면 미팅 → 계약 · 예비샵(팀장)', roles: ['sales', 'lead'], agent: 'sales' },
  { k: 'partners', n: '파트너샵 관리팀', sub: '계약 후 관리·재발주 (당분간 영업팀 겸임)', roles: ['manager'], fallback: ['sales'], agent: 'shop' },
  { k: 'finance', n: '재무·정산', sub: '비용·세무 (대표 + 세무사)', roles: ['admin'], agent: 'finance' },
  { k: 'marketing', n: '마케팅·홍보', sub: '콘텐츠·채널', roles: ['admin'], agent: 'marketing' },
  { k: 'stock', n: '물류·재고', sub: '미네랄 입고·출고·결제', roles: ['admin', 'tm', 'sales', 'lead', 'manager'], agent: 'stock' },
]
export const DEPT = Object.fromEntries(DEPTS.map((d) => [d.k, d]))

// 에이전트 얼굴·엔진·일정
export const AGENT_FACE = { secretary: '🗂️', scout: '🔭', sales: '🤝', shop: '🏪', finance: '🧾', marketing: '📣', stock: '📦' }
export const ENGINE = {
  secretary: '규칙 기반', scout: 'Claude Haiku · 음성 Gemini', sales: 'Claude Haiku', shop: '규칙 기반',
  finance: 'Claude Haiku', marketing: 'Gemini Flash-Lite', stock: '—',
}
export const SCHEDULE = {
  secretary: '매일 아침·저녁 브리핑 (대표는 팀 리포트) · 금 저녁 주간 리포트', scout: '텔레그램 메모가 올 때', sales: '미팅 날 아침 브리핑에 준비 메모 · 미팅 결과 저장 때',
  shop: '아침 브리핑에 재발주 3일 전부터', finance: '영수증이 올 때 · 말일 저녁 정산서', marketing: '화·목 09:00 초안', stock: '2차 개발',
}

// 상단 메뉴 (항상 보임)
export const TABS = [
  { k: 'hq', n: '사무실' },
  { k: 'ceo', n: '대표실' },
  { k: 'scout', n: '고객발굴' },
  { k: 'sales', n: '영업' },
  { k: 'trial', n: '예비샵' },
  { k: 'partners', n: '파트너샵' },
  { k: 'stock', n: '미네랄 재고' },
  { k: 'finance', n: '정산' },
  { k: 'marketing', n: '마케팅' },
  { k: 'schedule', n: '일정' },
  { k: 'report', n: '리포트' },
  { k: 'meeting', n: '팀회의' },
  { k: 'agents', n: 'AI 비서팀' },
  { k: 'team', n: '설정' },
]

/** 에이전트 지금 상태: off · working(최근 15분 안에 일함) · idle(+ 다음 할 일) */
export function agentState(k, { settings, runs = [], leads = [] }) {
  if (k === 'stock') { const on = settings?.agents?.stock?.on !== false; return on ? { st: 'idle', line: '매일 저녁 재고 변동을 담당에게 알려요' } : { st: 'off', line: '꺼짐' } }
  if (settings?.agents?.[k]?.on === false) return { st: 'off', line: '꺼짐' }
  const last = runs.find((r) => r.agent === k)
  if (last && Date.now() - new Date(last.at) < 15 * 6e4) return { st: 'working', line: last.title }
  const n = kst()
  const next = {
    secretary: (() => { const a = settings?.briefingTime || '08:30', p = settings?.eveningTime || '17:00'; const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }; return n.hm < hm(a) ? `오늘 ${a} 아침 브리핑` : n.hm < hm(p) ? `오늘 ${p} 저녁 브리핑` : `내일 ${a} 아침 브리핑` })(),
    scout: '메모 기다리는 중',
    sales: (() => { const up = leads.filter((l) => OPEN_STAGES.includes(l.stage) && l.appt?.at && l.appt.at >= n.at).sort((a, b) => a.appt.at.localeCompare(b.appt.at))[0]; return up ? `${fmtWhen(up.appt.at)} 미팅 준비 대기` : '다음 미팅 기다리는 중' })(),
    shop: (() => { const due = leads.filter((l) => l.stage === 'won' && l.partner?.nextReorder && daysBetween(n.date, l.partner.nextReorder) <= 3).length; return due ? `재발주 ${due}곳 · 아침 브리핑에 올림` : '재발주 때 기다리는 중' })(),
    finance: '영수증 기다리는 중',
    marketing: n.dow === 2 || n.dow === 4 ? (n.hm < 540 ? '오늘 09:00 초안 작성' : '다음 초안 화·목') : '다음 초안 화·목 09:00',
  }[k]
  return { st: 'idle', line: next, last }
}

/** 부서 사람: 그 역할 팀원, 없으면 겸임 역할 */
export function deptPeople(d, people) {
  const a = people.filter((m) => d.roles.includes(m.role))
  return a.length || !d.fallback ? a : people.filter((m) => d.fallback.includes(m.role))
}
export const titleOf = (m) => m?.title || ''
