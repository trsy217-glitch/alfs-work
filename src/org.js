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
  { k: 'trends', n: '트렌드 데일리', sub: '매일 SNS 트렌드·이슈 키워드·콘텐츠 제안', roles: ['admin'], agent: 'trend' },
  { k: 'partnerhub', n: '파트너샵', sub: '파트너샵 시스템 (준비 중) · 알프스 요정 안내', roles: ['manager'], fallback: ['sales'], agent: 'fairy' },
]
export const DEPT = Object.fromEntries(DEPTS.map((d) => [d.k, d]))

// 에이전트 얼굴·엔진·일정
export const AGENT_FACE = { secretary: '🗂️', scout: '🔭', sales: '🤝', shop: '🏪', finance: '🧾', marketing: '📣', stock: '📦', personal: '🧑‍💼', trend: '📈', fairy: '🧚' }
export const ENGINE = {
  secretary: '규칙 기반', scout: 'Claude Haiku · 음성 Gemini', sales: 'Claude Haiku', shop: '규칙 기반',
  finance: 'Claude Haiku', marketing: 'Gemini Flash-Lite · 유튜브/인스타 API', stock: '규칙 기반',
  personal: 'Claude Haiku (없으면 규칙)', trend: 'Gemini + 구글 검색 (없으면 구글 트렌드·유튜브 인기)', fairy: 'Claude Haiku',
}
export const SCHEDULE = {
  secretary: '매일 아침·저녁 브리핑 (대표는 팀 리포트) · 금 저녁 주간 리포트', scout: '텔레그램 메모가 올 때', sales: '미팅 날 아침 브리핑에 준비 메모 · 미팅 결과 저장 때',
  shop: '아침 브리핑에 재발주 3일 전부터', finance: '영수증이 올 때 · 말일 저녁 정산서', marketing: '화·목 09:00 초안 · 매일 SNS 계정 지표 분석', stock: '매일 저녁 재고 변동 + 매출·정산 요약',
  personal: '매일 아침 어제 정리·오늘 할 일 · 일요일 아침 주간 브리핑', trend: '매일 아침 트렌드 데일리', fairy: '물어볼 때 (파트너샵 화면)',
}

// 메뉴 화면 목록 — 주소(#키)는 예전 그대로, 새 화면만 추가 (journal · trends · partnerhub · dash)
export const TABS = [
  { k: 'today', n: '오늘 할 일' },
  { k: 'hq', n: '사무실' },
  { k: 'dash', n: '대시보드' },
  { k: 'ceo', n: '대표실' },
  { k: 'journal', n: '업무일지' },
  { k: 'marketing', n: '마케팅·SNS' },
  { k: 'trends', n: '트렌드 데일리' },
  { k: 'report', n: '성과 리포트' },
  { k: 'sheets', n: '고객 시트' },
  { k: 'scout', n: '고객발굴' },
  { k: 'sales', n: '업체 미팅' },
  { k: 'trial', n: '예비샵' },
  { k: 'partners', n: '파트너샵 관리' },
  { k: 'stock', n: '미네랄 재고' },
  { k: 'finance', n: '매출·정산' },
  { k: 'schedule', n: '일정' },
  { k: 'meeting', n: '팀회의' },
  { k: 'partnerhub', n: '파트너샵' },
  { k: 'agents', n: 'AI 비서팀' },
  { k: 'team', n: '설정' },
]
export const TAB = Object.fromEntries(TABS.map((t) => [t.k, t]))

// 고객 화면 묶음 — 주 메뉴의 '고객'은 역할에 맞는 첫 화면으로 연결
export const CUSTOMER_TABS = ['sheets', 'scout', 'sales', 'trial', 'partners']
export const customerHome = (role) => (role === 'admin' ? 'sheets' : role === 'tm' ? 'scout' : role === 'manager' ? 'partners' : 'sales')
// 주 메뉴 4개 (초보자·영업자도 헷갈리지 않게): 오늘 할 일 · 고객 · 업무일지 · 일정 — 나머지는 '더보기'
export const mainNav = (role) => [
  { k: 'today', n: '오늘 할 일' },
  { k: customerHome(role), n: '고객', on: CUSTOMER_TABS },
  { k: 'journal', n: '업무일지' },
  { k: 'schedule', n: '일정' },
]

// 상단 메뉴: 대표 아래 3개 부서 (1 기획부 · 2 영업부 · 3 운영관리) + 전사 화면 (더보기 안에서 씀)
export const NAV = [
  { k: 'hq' },
  { k: 'dash' },
  { k: 'ceo' },
  { k: 'journal' },
  { g: 'plan', n: '기획부', no: 1, tabs: ['marketing', 'trends', 'report'] },
  { g: 'salesdiv', n: '영업부', no: 2, tabs: ['sheets', 'scout', 'sales', 'trial', 'partners'] },
  { g: 'ops', n: '운영관리', no: 3, sub: '물류부', tabs: ['stock', 'finance'] },
  { k: 'meeting' },
  { k: 'schedule' },
  { k: 'partnerhub' },
  { k: 'agents' },
  { k: 'team' },
]
// 안쪽 화면 왼쪽 메뉴 — 대표 아래 부서 → 팀 (블로그형 화면)
export const SIDE = [
  { h: '대표', items: ['hq', 'dash', 'ceo', 'journal'] },
  { h: '① 기획부', g: 'plan', teams: [{ t: '마케팅·SNS팀', items: ['marketing', 'trends', 'report'] }] },
  { h: '② 영업부', g: 'salesdiv', teams: [{ t: '고객 리스트', items: ['sheets'] }, { t: '고객발굴팀 (TM)', items: ['scout'], roles: ['tm'] }, { t: '영업팀', items: ['sales', 'trial'], roles: ['sales', 'lead'] }, { t: '파트너샵 관리팀', items: ['partners'], roles: ['manager'] }] },
  { h: '③ 운영관리 (물류부)', g: 'ops', teams: [{ t: '물류팀', items: ['stock'] }, { t: '재무·정산', items: ['finance'] }] },
  { h: '전사', items: ['meeting', 'schedule', 'partnerhub', 'agents', 'team'] },
]

export const groupOf = (tab) => NAV.find((n) => n.g && n.tabs.includes(tab)) || null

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
    personal: (() => { const a = settings?.briefingTime || '08:30'; return n.dow === 0 && n.hm < 600 ? '오늘 아침 주간 브리핑' : `매일 ${a} 개인 브리핑` })(),
    trend: n.hm < 480 ? '오늘 08:00 트렌드 데일리' : '내일 08:00 트렌드 데일리',
    fairy: '파트너샵 질문 기다리는 중',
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
