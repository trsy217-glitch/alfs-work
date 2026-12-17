import { addDays } from './time.js'

// 업무일지 — 앱·서버·브리핑이 함께 씀
//   journals/{uid_날짜} { uid, name, date, items:[{ text, cat, done, auto, leadId, leadName, sent }], counts:{cat:n}, issue, tomorrow, at, updatedAt }
// · 항목마다 고객을 연결할 수 있음 → 고객별로 모아 보고, 직접 쓴 항목은 그 고객 카드(영업부)에 기록으로 보냄(sent)
// · 체크한 항목은 분류(cat)별로 자동 정리되어 저장되고 (counts)
// · 모아보기에서 CSV 로 내려받거나, 구글 시트의 '업무일지_이름' 탭(개인 업무 시트)으로 보냅니다.

export const JCATS = [
  { k: 'sales', n: '영업 (통화·미팅)', dept: '영업부' },
  { k: 'trial', n: '예비샵', dept: '영업부' },
  { k: 'partner', n: '파트너샵 관리', dept: '영업부' },
  { k: 'plan', n: '마케팅·콘텐츠', dept: '기획부' },
  { k: 'logi', n: '재고·출고·택배', dept: '운영관리' },
  { k: 'money', n: '매출·정산·비용', dept: '운영관리' },
  { k: 'meet', n: '회의·교육', dept: '공통' },
  { k: 'etc', n: '행정·기타', dept: '공통' },
]
export const JCAT = Object.fromEntries(JCATS.map((c) => [c.k, c]))

// 글자로 분류 고르기 (먼저 맞는 것)
const RULES = [
  ['trial', /예비샵|체험|위탁|7일 ?체크/],
  ['partner', /파트너샵|재발주|재주문|관리 방문|정기 방문/],
  ['logi', /재고|입고|출고|택배|송장|배송|물류|불출/],
  ['money', /정산|영수증|매출|매입|비용|세금|세무|수당|입금|결제/],
  ['plan', /블로그|인스타|유튜브|릴스|콘텐츠|촬영|편집|홍보|SNS|게시|카드뉴스|광고|마케팅|트렌드/i],
  ['meet', /회의|교육|세미나|미팅 준비 회의|주간회의|팀회의|강의/],
  ['sales', /통화|전화|미팅|상담|제안|계약|견적|방문|발굴|TM|콜|고객/],
]
export function classify(text = '') {
  for (const [k, re] of RULES) if (re.test(text)) return k
  return 'etc'
}

// 앱의 기록 종류 → 분류
const TYPE_CAT = { create: 'sales', call: 'sales', book: 'sales', meet: 'sales', contract: 'sales', trial: 'trial', manage: 'partner', order: 'partner', note: null }
const TYPE_N = { create: '발굴 등록', call: '통화', book: '미팅 예약', meet: '미팅', contract: '계약', trial: '예비샵', manage: '관리', order: '주문', note: '메모' }

/** 그날 내가 남긴 기록·일정·끝낸 업무로 일지 항목을 미리 채움 (체크된 상태) */
export function autoItems(uid, date, { activity = [], events = [], jobs = [], stockMoves = [] } = {}) {
  const items = []
  const seen = new Set()
  const add = (text, cat, lead) => { const t = String(text).trim().slice(0, 200); if (!t || seen.has(t)) return; seen.add(t); items.push({ text: t, cat: cat || classify(t), done: true, auto: true, ...(lead?.leadId ? { leadId: lead.leadId, leadName: lead.leadName || '' } : {}) }) }
  for (const a of activity) {
    if (a.by !== uid || String(a.at).slice(0, 10) !== date) continue
    const body = `${a.leadName || ''} ${TYPE_N[a.type] || '기록'}${a.text ? ` — ${String(a.text).slice(0, 80)}` : ''}`
    add(body, TYPE_CAT[a.type] || classify(body), a)
  }
  for (const e of events) {
    if (String(e.at || '').slice(0, 10) !== date) continue
    if (e.who && e.who !== 'all' && e.who !== uid) continue   // 내 일정 + 모두의 일정
    add(`${String(e.at || '').slice(11, 16)} ${e.title || '일정'}`.trim(), null)
  }
  for (const j of jobs) {
    if (j.to !== uid || j.status !== 'done' || String(j.doneAt || j.updatedAt || '').slice(0, 10) !== date) continue
    add(`업무 완료 · ${j.title}`, null)
  }
  for (const m of stockMoves) {
    if (m.by !== uid || String(m.date || m.at || '').slice(0, 10) !== date) continue
    add(`${m.kind === 'in' ? '입고' : '출고'} ${m.item || '미네랄'} ${m.qty || ''}${m.party ? ` · ${m.party}` : ''}`, 'logi', m.leadId ? { leadId: m.leadId, leadName: m.party } : null)
  }
  return items
}

/** 체크된 항목 분류별 개수 */
export function countByCat(items = []) {
  const c = {}
  for (const it of items) if (it.done && it.text?.trim()) c[it.cat || 'etc'] = (c[it.cat || 'etc'] || 0) + 1
  return c
}

/** 저장할 모양으로 정리 */
export function journalRow({ uid, name, date, items = [], issue = '', tomorrow = '' }) {
  const clean = items.filter((i) => String(i.text || '').trim()).slice(0, 60).map((i) => ({ text: String(i.text).trim().slice(0, 200), cat: JCAT[i.cat] ? i.cat : classify(i.text), done: !!i.done, auto: !!i.auto, ...(i.leadId ? { leadId: String(i.leadId), leadName: String(i.leadName || '').slice(0, 40), sent: !!i.sent } : {}) }))
  return { uid, name: name || '', date, items: clean, counts: countByCat(clean), issue: String(issue).trim().slice(0, 1000), tomorrow: String(tomorrow).trim().slice(0, 1000) }
}

/** 시트·CSV 한 줄씩: 항목마다 한 줄 */
export const SHEET_HEAD = ['날짜', '이름', '부서', '분류', '고객', '한 일', '완료', '자동', '공유·이슈', '내일 할 일', '일지 ID']
export function journalLines(j) {
  const base = (it) => [j.date, j.name || '', JCAT[it.cat]?.dept || '', JCAT[it.cat]?.n || '기타', it.leadName || '', it.text, it.done ? 'O' : '', it.auto ? '자동' : '', '', '', `${j.uid}_${j.date}`]
  const rows = (j.items || []).map(base)
  if (j.issue || j.tomorrow || !rows.length) rows.push([j.date, j.name || '', '', '메모', '', '', '', '', j.issue || '', j.tomorrow || '', `${j.uid}_${j.date}`])
  return rows
}

// 0. 분류별 요약 — 사람 × 월마다 8가지 분류 개수 (체크한 항목만)
export const JSUM_HEAD = ['이름', '월', '일지 쓴 날', ...JCATS.map((c) => `${c.n} (${c.dept})`), '합계', '공유·이슈 건수']
export function journalSummary(journals = []) {
  const by = {}
  for (const j of journals) {
    const key = `${j.name || j.uid}|${String(j.date).slice(0, 7)}`
    const o = (by[key] ||= { name: j.name || j.uid, month: String(j.date).slice(0, 7), days: 0, c: {}, issues: 0 })
    o.days++
    for (const [k, n] of Object.entries(j.counts || countByCat(j.items))) o.c[k] = (o.c[k] || 0) + n
    if (j.issue) o.issues++
  }
  return Object.values(by).sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name, 'ko'))
    .map((o) => [o.name, o.month, o.days, ...JCATS.map((c) => o.c[c.k] || 0), Object.values(o.c).reduce((a, b) => a + b, 0), o.issues])
}

const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
/** 엑셀·구글 시트에서 한글이 안 깨지게 BOM 포함 CSV */
export function journalCsv(journals = []) {
  const lines = [SHEET_HEAD, ...journals.slice().sort((a, b) => (a.date === b.date ? String(a.name).localeCompare(String(b.name), 'ko') : a.date.localeCompare(b.date))).flatMap(journalLines)]
  return '﻿' + lines.map((r) => r.map(q).join(',')).join('\r\n')
}

/** 고객별로 모아 보기 — 고객이 연결된 체크 항목만, 최근 순 */
export function journalByCustomer(journals = []) {
  const m = {}
  for (const j of journals) for (const it of j.items || []) {
    if (!it.done || !it.leadId) continue
    const g = (m[it.leadId] ||= { leadId: it.leadId, leadName: it.leadName || '', items: [] })
    g.items.push({ date: j.date, name: j.name || '', text: it.text, cat: it.cat, auto: !!it.auto })
  }
  return Object.values(m).map((g) => ({ ...g, items: g.items.sort((a, b) => b.date.localeCompare(a.date)) })).sort((a, b) => b.items[0].date.localeCompare(a.items[0].date) || a.leadName.localeCompare(b.leadName, 'ko'))
}

/** 팝업에 띄울 날짜: 오전에 어제 일지가 비어 있으면 어제, 아니면 오늘 */
export function journalDateFor(now, has = () => false) {
  const y = addDays(now.date, -1)
  if (now.hm < 12 * 60 && !has(y)) return y
  return now.date
}
