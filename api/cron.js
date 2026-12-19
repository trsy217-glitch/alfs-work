// GET/POST /api/cron — 예약 작업 (Authorization: Bearer CRON_SECRET)
//   · GitHub Actions 가 15분마다 부르고, Vercel 크론이 하루 2번 한 번 더 부릅니다 (빠짐 방지)
// 텔레그램으로 먼저 보내는 것은 하루 2번 브리핑뿐입니다 (대표 결정 2026-11-01). 그 밖의 때에는 물어볼 때만 답합니다.
//   · 아침 브리핑 (기본 08:30)  — 각자 이름으로 오늘 할 일, 대표는 팀 전체 아침 리포트
//   · 저녁 브리핑 (기본 17:00)  — 각자 오늘 한 일·남은 일·내일 일정, 대표는 팀 전체 저녁 리포트
//     (금요일 저녁 리포트에는 주간 리포트, 말일 저녁 리포트에는 정산서를 붙임)
//   · 화·목 09:00 마케팅 초안 — 앱에만 만들어 둠 (알림 없음)
//   · 월요일 07:00 이후 — 지난주 주간 고객 리포트를 구글 시트로 (REPORT_SHEET_URL 이 있을 때)
//   · 매일 22:00 이후 — 이번 달 재고·매출매입을 구글 시트로 한 번 더 (1일에는 지난달도) (BOOK_SHEET_URL 이 있을 때)
//   · 매일 22:00 이후 — 고객 리스트(TM명단 · 영업·예비샵 · 파트너샵)를 구글 시트로 (CUSTOMER_SHEET_URL 이 있을 때)
//   · 개인비서(직원마다): 아침 브리핑 안에 '어제 한 일 · 오늘 일정·할 일·수행할 것·알릴 것' / 대표비서: 대표 브리핑에 팀 보고
//   · 일요일 아침(브리핑 시각) — 개인비서 주간 브리핑 (사용자 요청으로 따로 보냄)
//   · 매일 08:00 이후 — 트렌드 데일리 · SNS 계정 지표 (앱에 쌓기만, 알림 없음)
import { adminReady, db, iso, list, getSettings, agentOn, logRun, membersAll } from './_lib/admin.js'
import { hasAI } from './_lib/ai.js'
import { prepFor, weeklyDraft } from './_lib/agents.js'
import { loadBriefData, sendBriefing } from './_lib/brief.js'
import { weeklyReport, monthlySettlement } from '../shared/work.js'
import { OPEN_STAGES } from '../shared/constants.js'
import { kst, addDays, lastDayOfMonth, weekDays } from '../shared/time.js'
import { hasSheet, sendWeekToSheet, hasBookSheet, sendBookToSheet, hasCustomerSheet, sendCustomersToSheet, hasJournalSheet, sendJournalsToSheet } from './_lib/sheet.js'
import { syncBrain } from './_lib/brain.js'
import { runSecretaries, sendWeekly } from './_lib/personal.js'
import { salesDigest, opsDigest } from '../shared/divisions.js'
import { runTrends, runSns } from './_lib/trends.js'

const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0) }

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET
  const auth = String(req.headers.authorization || '')
  if (!secret || auth !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' })
  if (!adminReady()) return res.status(501).json({ error: 'FIREBASE_SERVICE_ACCOUNT 없음' })
  const now = kst(req.query?.at ? new Date(req.query.at) : new Date())
  const out = await runCron(now)
  return res.json(out)
}

export async function runCron(now) {
  const d = db()
  const stateRef = d.collection('system').doc('cron')
  const state = (await stateRef.get()).data() || {}
  const settings = await getSettings()
  const done = []
  const dayOk = settings.briefDays === 'weekdays' ? now.dow >= 1 && now.dow <= 5 : true
  let members = null
  const team = async () => (members ||= (await membersAll()).filter((m) => m.role !== 'pending'))
  const mark = {}
  const am = hm(settings.briefingTime || '08:30'), pm = hm(settings.eveningTime || '17:00')

  // 1) 아침 브리핑 — 정한 시각부터 4시간 안에 한 번 (예약 작업이 늦게 돌아도 빠지지 않게)
  if (dayOk && now.hm >= am && now.hm < am + 240 && state.morningDate !== now.date && agentOn(settings, 'secretary')) {
    mark.morningDate = now.date
    await stateRef.set({ morningDate: now.date }, { merge: true }) // 두 번 보내지 않게 먼저 표시
    // 오늘 미팅인데 준비 메모가 없으면 먼저 만들어 둠 (브리핑에 함께 들어감)
    if (hasAI() && agentOn(settings, 'sales')) {
      const todays = list(await d.collection('leads').where('appt.at', '>=', `${now.date}T00:00`).where('appt.at', '<=', `${now.date}T23:59`).get())
        .filter((l) => OPEN_STAGES.includes(l.stage) && !l.prep?.text).slice(0, 6)
      for (const l of todays) await prepFor(l.id).catch(() => null)
    }
    // 개인비서 보고를 먼저 만들어 각자 브리핑에 붙임 (대표는 대표비서 팀 보고도)
    let sec = null
    if (agentOn(settings, 'personal')) {
      try { sec = await runSecretaries(now, { kind: 'daily', settings, people: await team() }); await logRun('personal', `개인비서 보고 ${sec.reports.length}명`, sec.ceo?.text || '', { engine: hasAI() ? 'Claude + 규칙' : '규칙', day: now.date }) } catch (e) { console.error('personal', e.message) }
    }
    // 부서 총괄: 영업부총괄(대표·영업·팀장) · 물류 재고와 정산(대표)
    const bd = await loadBriefData(now)
    const names = Object.fromEntries((bd.members || []).map((m) => [m.id, m.name]))
    const sd = agentOn(settings, 'sales') ? salesDigest(bd.leads, now, (id) => names[id]) : null
    const od = agentOn(settings, 'stock') ? opsDigest(bd.stock, Number(settings.safetyStock) || 10) : null
    if (sd) await logRun('sales', '영업부총괄 · 진행 상황과 다음 스텝', sd.text, { engine: '규칙', day: now.date })
    if (od) await logRun('stock', '물류 · 재고와 정산', od.text, { engine: '규칙', day: now.date })
    const div = (m) => [...(sd && ['admin', 'sales', 'lead'].includes(m.role) ? [sd] : []), ...(od && m.role === 'admin' ? [od] : [])]
    const r = await sendAll(await team(), 'morning', now, [], sec, div)
    await logRun('secretary', `아침 브리핑 ${r.sent.length}명 발송`, r.text, { engine: '규칙', day: now.date })
    done.push(`morning:${r.sent.length}`)
  }

  // 2) 저녁 브리핑 — 정한 시각부터 23시 전까지 한 번
  if (dayOk && now.hm >= pm && now.hm < 23 * 60 && state.eveningDate !== now.date && agentOn(settings, 'secretary')) {
    mark.eveningDate = now.date
    await stateRef.set({ eveningDate: now.date }, { merge: true })
    const extra = []
    if (now.dow === 5) {
      const week = weekDays(now.date)
      const startIso = new Date(Date.parse(`${week[0]}T00:00:00+09:00`)).toISOString()
      const activity = list(await d.collection('activity').where('at', '>=', startIso).get())
      extra.push(weeklyReport(await loadBriefData(now), activity, now))
    }
    if (now.date === lastDayOfMonth(now.date) && agentOn(settings, 'finance')) {
      const month = now.date.slice(0, 7)
      extra.push(monthlySettlement(list(await d.collection('expenses').where('month', '==', month).get()), await team(), month))
    }
    const r = await sendAll(await team(), 'evening', now, extra)
    await logRun('secretary', `저녁 브리핑 ${r.sent.length}명 발송`, r.text, { engine: '규칙', day: now.date })
    for (const x of extra) await logRun(x.title.includes('정산') ? 'finance' : 'secretary', x.title, x.text, { engine: '규칙', day: now.date })
    done.push(`evening:${r.sent.length}`)
  }

  // 2-1) 일요일 아침 — 개인비서 주간 브리핑 (브리핑 시각부터 4시간 안에 한 번)
  if (now.dow === 0 && now.hm >= am && now.hm < am + 240 && state.weeklySecDate !== now.date && agentOn(settings, 'personal')) {
    mark.weeklySecDate = now.date
    await stateRef.set({ weeklySecDate: now.date }, { merge: true })
    try { const sent = await sendWeekly(now, settings); done.push(`weekly-sec:${sent.length}`) } catch (e) { console.error('weekly-sec', e.message) }
  }

  // 2-2) 매일 08:00 이후 — 트렌드 데일리 · SNS 계정 지표 (앱에 쌓기만)
  if (now.hm >= 480 && state.trendDate !== now.date && agentOn(settings, 'trend')) {
    mark.trendDate = now.date
    try { const t = await runTrends(now); done.push(`trend:${t.keywords?.length || 0}`) } catch (e) { console.error('trend', e.message) }
  }
  if (now.hm >= 480 && state.snsDate !== now.date && agentOn(settings, 'marketing')) {
    mark.snsDate = now.date
    try { const r = await runSns(now, settings); if (r) done.push(`sns:${r.accounts?.length || 0}`) } catch (e) { console.error('sns', e.message) }
  }

  // 3) 화·목 09:00 마케팅 초안 (앱에만, 알림 없음)
  if ((now.dow === 2 || now.dow === 4) && now.hm >= 540 && state.marketingDate !== now.date && agentOn(settings, 'marketing') && hasAI()) {
    mark.marketingDate = now.date
    const n = (state.marketingN || 0)
    try { await weeklyDraft(n); mark.marketingN = n + 1; done.push('marketing') } catch (e) { console.error('draft', e.message) }
  }

  // 4) 월요일 아침 — 지난주 고객 리포트를 구글 시트로 (주 1번)
  if (now.dow === 1 && now.hm >= 420 && hasSheet()) {
    const lastMon = addDays(weekDays(now.date)[0], -7)
    if (state.sheetWeek !== lastMon) {
      mark.sheetWeek = lastMon
      try {
        const r = await sendWeekToSheet(lastMon, '자동 (월요일)')
        if (r.ok) {
          await d.collection('system').doc('reportSheet').set({ [lastMon]: { at: iso(), by: '자동', rows: r.rows } }, { merge: true })
          await logRun('secretary', `주간 고객 리포트 → 구글 시트 · ${r.summary.label}`, `발굴 ${r.summary.scouted} · 통화 ${r.summary.calls} · 미팅 예약 ${r.summary.booked} · 미팅 ${r.summary.met} · 계약 ${r.summary.won}`, { engine: '규칙', day: now.date })
          done.push('sheet')
        } else { delete mark.sheetWeek; console.error('sheet', r.reason) }
      } catch (e) { delete mark.sheetWeek; console.error('sheet', e.message) }
    }
  }

  // 5) 매일 밤 — 재고·매출매입 장부를 구글 시트로 (앱에서 놓친 것까지 맞춤)
  if (now.hm >= 1320 && hasBookSheet() && state.bookDay !== now.date) {
    mark.bookDay = now.date
    const months = [now.date.slice(0, 7)]
    if (now.date.endsWith('-01')) months.unshift(addDays(now.date, -1).slice(0, 7))
    for (const m of months) {
      try { const r = await sendBookToSheet(m, '자동 (매일 밤)'); if (r.ok) done.push(`book ${m}`); else console.error('book', r.reason) } catch (e) { console.error('book', e.message) }
    }
  }

  // 5-1) 고객 명단 · 진행 상황 → 구글 시트 (CUSTOMER_SHEET_URL 이 있을 때)
  //   고객 카드가 바뀌면 15분 안에 (근무 시간 07~23시) + 매일 밤 한 번 더
  if (hasCustomerSheet()) {
    const nightly = now.hm >= 1320 && state.customerDay !== now.date
    let changed = false
    if (!nightly && now.hm >= 420 && now.hm < 1380) {
      const top = await d.collection('leads').orderBy('updatedAt', 'desc').limit(1).get().catch(() => null)
      const last = top?.docs[0]?.data()?.updatedAt || ''
      changed = Boolean(last && last > (state.customerAt || ''))
    }
    if (nightly || changed) {
      if (nightly) mark.customerDay = now.date
      mark.customerAt = iso()
      try { const r = await sendCustomersToSheet(nightly ? '자동 (매일 밤)' : '자동 (고객 변경)'); if (r.ok) done.push(`customers ${r.counts.tm}/${r.counts.sales}/${r.counts.partner}`); else console.error('customers', r.reason) } catch (e) { console.error('customers', e.message) }
    }
  }

  // 5-2) 매일 밤 — 오늘·어제 업무일지를 구글 시트로 한 번 더 (저장할 때 못 간 것까지 맞춤)
  if (now.hm >= 1330 && hasJournalSheet() && state.journalDay !== now.date) {
    mark.journalDay = now.date
    try {
      const js = list(await d.collection('journals').where('date', '>=', addDays(now.date, -1)).get())
      if (js.length) { const r = await sendJournalsToSheet(js, '자동 (매일 밤)'); if (r.ok) done.push(`journals ${r.rows}`); else console.error('journals', r.reason) }
    } catch (e) { console.error('journals', e.message) }
  }

  // 6) 알파 Brain — 바뀐 고객 기록·회의록을 지식으로 쌓고 고객별로 다시 학습 (30분마다, 한 번에 15곳)
  if (!state.brainAt || Date.now() - Date.parse(state.brainAt) > 30 * 6e4) {
    mark.brainAt = iso()
    try { const r = await syncBrain({ max: 15 }); if (r.leads || r.added) done.push(`brain ${r.leads}곳 +${r.added}`) } catch (e) { console.error('brain', e.message) }
  }

  // 오래된 텔레그램 저장 대기 정리 (하루 지난 것)
  if (!state.cleanDate || state.cleanDate !== now.date) {
    const old = await d.collection('tgPending').where('at', '<', new Date(Date.now() - 86400e3).toISOString()).limit(100).get()
    for (const s of old.docs) await s.ref.delete()
    mark.cleanDate = now.date
  }

  await stateRef.set({ ...mark, lastRun: iso(), lastDone: done }, { merge: true })
  return { ok: true, at: now.at, done }
}

/** 팀원 각자에게 (대표는 팀 리포트) — 텔레그램 연결한 사람만 */
async function sendAll(people, kind, now, extra = [], sec = null, div = () => []) {
  const data = await loadBriefData(now)
  const sent = [], skipped = []
  for (const m of people) {
    if (!m.tgChatId) { skipped.push(m.name); continue }
    try {
      const mine = [...(m.role === 'admin' ? extra : []), ...(sec?.byUid?.[m.id] ? [sec.byUid[m.id]] : []), ...(m.role === 'admin' && sec?.ceo ? [sec.ceo] : []), ...div(m)]
      const r = await sendBriefing(m, data, kind, mine, now)
      if (r?.ok === false) skipped.push(`${m.name}(${r.description || '전송 실패'})`); else sent.push(m.name)
    } catch (e) { skipped.push(`${m.name}(${e.message})`) }
  }
  return { sent, skipped, text: `보냄: ${sent.join(' · ') || '없음'}${skipped.length ? `\n못 보냄: ${skipped.join(' · ')} — 텔레그램 연결 확인` : ''}` }
}

function addMinutes(at, n) {
  const [dd, t] = at.split('T'); const [h, m] = t.split(':').map(Number)
  const total = h * 60 + m + n
  const day = addDays(dd, Math.floor(total / 1440))
  const r = ((total % 1440) + 1440) % 1440
  return `${day}T${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`
}
export { addMinutes }
