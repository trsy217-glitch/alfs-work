// 주간 고객 리포트 → 구글 시트 (Apps Script 웹 앱)
// Vercel 환경 변수:
//   REPORT_SHEET_URL     Apps Script 웹 앱 주소 (docs/weekly-report-sheet.gs 를 배포해서 나온 /exec 주소)
//   REPORT_SHEET_SECRET  아무 긴 문자열. Apps Script 코드의 SECRET 과 똑같이.
// 같은 주를 다시 보내면 시트에서 그 주 줄을 지우고 새로 씁니다 (몇 번 보내도 한 벌만 남음).
import { db, list } from './admin.js'
import { weeklyCustomerReport, weekRange } from '../../shared/report.js'
import { bookSheetData } from '../../shared/stock.js'
import { journalLines, journalTabs, SHEET_HEAD, JSUM_HEAD, JSECS, journalSummary, journalByCustomer, JCAT } from '../../shared/journal.js'
import { customerSheets, customerSummary, SHEETS, SUMMARY } from '../../shared/customerSheets.js'
import { kst } from '../../shared/time.js'

export const hasSheet = () => Boolean(process.env.REPORT_SHEET_URL && process.env.REPORT_SHEET_SECRET)

/** 그 주 데이터를 Firestore 에서 모아 리포트로 */
export async function buildWeek(mon) {
  const d = db()
  const { startIso, endIso } = weekRange(mon)
  const [leads, members, activity] = await Promise.all([
    d.collection('leads').get().then(list),
    d.collection('members').get().then(list),
    d.collection('activity').where('at', '>=', startIso).where('at', '<', endIso).get().then(list),
  ])
  return weeklyCustomerReport({ leads, members, activity }, mon)
}

/** 시트로 보내기 → { ok, reason } */
export async function sendWeekToSheet(mon, by = '') {
  if (!hasSheet()) return { ok: false, reason: 'REPORT_SHEET_URL · REPORT_SHEET_SECRET 환경 변수가 아직 없어요.' }
  const r = await buildWeek(mon)
  const body = { secret: process.env.REPORT_SHEET_SECRET, by, sentAt: new Date().toISOString(), ...r }
  let res, text = ''
  try {
    res = await fetch(process.env.REPORT_SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
    text = (await res.text()).slice(0, 120)
  } catch (e) { return { ok: false, reason: `구글 시트에 연결하지 못했어요. (${String(e?.message || e).slice(0, 80)})` } }
  if (text === 'ok') return { ok: true, summary: r.summary, rows: r.rows.length }
  if (text === 'no') return { ok: false, reason: 'SECRET 이 서로 달라요. Apps Script 의 SECRET 과 Vercel 의 REPORT_SHEET_SECRET 을 똑같이 맞추고 Redeploy 해 주세요.' }
  if (/<html/i.test(text)) return { ok: false, reason: `웹 앱에 들어가지 못했어요(HTTP ${res.status}). Apps Script 배포의 액세스 권한을 '모든 사용자'로, 주소가 /exec 로 끝나는지 확인해 주세요.` }
  return { ok: false, reason: `시트가 예상과 다른 답을 했어요: ${text}` }
}

// ─────────────────────────────────────────────────────────────
// 미네랄 재고 · 매출·매입 장부 → 구글 시트 (docs/book-sheet.gs)
//   BOOK_SHEET_URL     Apps Script 웹 앱 주소 (/exec)
//   BOOK_SHEET_SECRET  Apps Script 코드의 SECRET 과 같은 값
// 그 달을 보낼 때마다 시트에서 그 달 줄을 지우고 새로 씁니다.

export const hasBookSheet = () => Boolean(process.env.BOOK_SHEET_URL && process.env.BOOK_SHEET_SECRET)

export async function sendBookToSheet(month, by = '') {
  if (!hasBookSheet()) return { ok: false, reason: 'BOOK_SHEET_URL · BOOK_SHEET_SECRET 환경 변수가 아직 없어요.' }
  const d = db()
  const [stock, ledger, members, expenses] = await Promise.all([
    d.collection('stock').get().then(list),
    d.collection('ledger').where('month', '==', month).get().then(list),
    d.collection('members').get().then(list),
    d.collection('expenses').where('month', '==', month).get().then(list),
  ])
  const data = bookSheetData({ stock, ledger, members, expenses }, month)
  const body = { secret: process.env.BOOK_SHEET_SECRET, by, sentAt: new Date().toISOString(), ...data }
  let res, text = ''
  try {
    res = await fetch(process.env.BOOK_SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
    text = (await res.text()).slice(0, 120)
  } catch (e) { return { ok: false, reason: `구글 시트에 연결하지 못했어요. (${String(e?.message || e).slice(0, 80)})` } }
  if (text === 'ok') return { ok: true, month, rows: data.book.length, totals: data.totals }
  if (text === 'no') return { ok: false, reason: 'SECRET 이 서로 달라요. Apps Script 의 SECRET 과 Vercel 의 BOOK_SHEET_SECRET 을 똑같이 맞추고 Redeploy 해 주세요.' }
  if (/<html/i.test(text)) return { ok: false, reason: `웹 앱에 들어가지 못했어요(HTTP ${res.status}). Apps Script 배포의 액세스 권한을 '모든 사용자'로, 주소가 /exec 로 끝나는지 확인해 주세요.` }
  return { ok: false, reason: `시트가 예상과 다른 답을 했어요: ${text}` }
}

// ─────────────────────────────────────────────────────────────
// 업무일지 → 구글 시트 (docs/journal-sheet.gs) — 직원마다 '업무일지_이름' 탭 (각자의 업무 시트)
//   JOURNAL_SHEET_URL     Apps Script 웹 앱 주소 (/exec)
//   JOURNAL_SHEET_SECRET  Apps Script 코드의 SECRET 과 같은 값
// 같은 일지를 다시 보내면 그 일지 줄을 지우고 새로 씁니다 (몇 번 보내도 한 벌만 남음).

export const hasJournalSheet = () => Boolean(process.env.JOURNAL_SHEET_URL && process.env.JOURNAL_SHEET_SECRET)

export async function sendJournalsToSheet(journals, by = '') {
  if (!hasJournalSheet()) return { ok: false, reason: 'JOURNAL_SHEET_URL · JOURNAL_SHEET_SECRET 환경 변수가 아직 없어요. (docs/journal-sheet.gs 안내 참고)' }
  // 직원 모두의 탭(아직 안 쓴 사람도): "1. 이소영 업무일지" … + 0. 분류별 요약 + 0. 고객별 업무
  const d = db()
  const [members, all] = await Promise.all([d.collection('members').get().then(list), d.collection('journals').get().then(list)])
  const names = members.filter((m) => m.role !== 'pending' && m.name).map((m) => m.name)
  for (const j of journals) if (!names.includes(j.name || j.uid)) names.push(j.name || j.uid)
  const tabs = journalTabs(names)
  const tabOf = Object.fromEntries(tabs.map((t) => [t.name, t.tab]))
  const people = {}
  for (const j of journals) (people[tabOf[j.name || j.uid]] ||= []).push(...journalLines(j))
  const body = {
    secret: process.env.JOURNAL_SHEET_SECRET, by, sentAt: new Date().toISOString(), v: 2, head: SHEET_HEAD,
    ids: journals.map((j) => j.id || `${j.uid}_${j.date}`), tabs: tabs.map((t) => ({ ...t, old: `업무일지_${t.name}` })), people,
    secColors: Object.fromEntries(JSECS.map((c) => [c.n, c.color])),
    summary: { head: JSUM_HEAD, rows: journalSummary(all) },
    byLead: { head: ['고객', '날짜', '이름', '분류', '한 일'], rows: journalByCustomer(all).flatMap((g) => g.items.map((i) => [g.leadName, i.date, i.name, JCAT[i.cat]?.n || '', i.text])) },
  }
  let res, text = ''
  try {
    res = await fetch(process.env.JOURNAL_SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
    text = (await res.text()).slice(0, 120)
  } catch (e) { return { ok: false, reason: `구글 시트에 연결하지 못했어요. (${String(e?.message || e).slice(0, 80)})` } }
  if (text === 'ok') return { ok: true, rows: Object.values(people).reduce((n, r) => n + r.length, 0), people: Object.keys(people).length }
  if (text === 'bad') return { ok: false, reason: '시트의 Apps Script 가 예전 코드예요. docs/journal-sheet.gs 새 코드로 바꾸고 [배포 관리 → 새 버전]으로 다시 배포해 주세요.' }
  if (text === 'no') return { ok: false, reason: 'SECRET 이 서로 달라요. Apps Script 의 SECRET 과 Vercel 의 JOURNAL_SHEET_SECRET 을 똑같이 맞추고 Redeploy 해 주세요.' }
  if (/<html/i.test(text)) return { ok: false, reason: `웹 앱에 들어가지 못했어요(HTTP ${res.status}). 배포 액세스 권한을 '모든 사용자'로, 주소가 /exec 로 끝나는지 확인해 주세요.` }
  return { ok: false, reason: `시트가 예상과 다른 답을 했어요: ${text}` }
}

// ─────────────────────────────────────────────────────────────
// 고객 리스트 → 구글 시트 (docs/customer-sheet.gs) — 탭: 0. 업종별 요약 · 1. TM 명단 · 2. 영업·미팅·예비샵 · 3. 파트너샵
//   CUSTOMER_SHEET_URL     Apps Script 웹 앱 주소 (/exec)
//   CUSTOMER_SHEET_SECRET  Apps Script 코드의 SECRET 과 같은 값
// 보낼 때마다 세 탭을 지금 상태로 통째로 다시 씁니다 (시트 = 지금의 고객 리스트).
export const hasCustomerSheet = () => Boolean(process.env.CUSTOMER_SHEET_URL && process.env.CUSTOMER_SHEET_SECRET)

export async function sendCustomersToSheet(by = '') {
  if (!hasCustomerSheet()) return { ok: false, reason: 'CUSTOMER_SHEET_URL · CUSTOMER_SHEET_SECRET 환경 변수가 아직 없어요. (docs/customer-sheet.gs 안내 참고)' }
  const d = db()
  const [leads, activity, stock, members] = await Promise.all([
    d.collection('leads').get().then(list),
    d.collection('activity').get().then(list),
    d.collection('stock').get().then(list).catch(() => []),
    d.collection('members').get().then(list),
  ])
  const data = customerSheets({ leads, activity, stock, members }, kst().date)
  const tabs = [{ name: SUMMARY.tab, head: SUMMARY.head, rows: customerSummary(leads) }, ...SHEETS.map((x) => ({ name: x.tab, old: x.old, head: x.head, rows: data[x.k] }))]
  const body = { secret: process.env.CUSTOMER_SHEET_SECRET, by, sentAt: new Date().toISOString(), tabs }
  let res, text = ''
  try {
    res = await fetch(process.env.CUSTOMER_SHEET_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), redirect: 'follow' })
    text = (await res.text()).slice(0, 120)
  } catch (e) { return { ok: false, reason: `구글 시트에 연결하지 못했어요. (${String(e?.message || e).slice(0, 80)})` } }
  if (text === 'ok') return { ok: true, counts: Object.fromEntries(SHEETS.map((x) => [x.k, data[x.k].length])) }
  if (text === 'no') return { ok: false, reason: 'SECRET 이 서로 달라요. Apps Script 의 SECRET 과 Vercel 의 CUSTOMER_SHEET_SECRET 을 똑같이 맞추고 Redeploy 해 주세요.' }
  if (/<html/i.test(text)) return { ok: false, reason: `웹 앱에 들어가지 못했어요(HTTP ${res.status}). 배포 액세스 권한을 '모든 사용자'로, 주소가 /exec 로 끝나는지 확인해 주세요.` }
  return { ok: false, reason: `시트가 예상과 다른 답을 했어요: ${text}` }
}
