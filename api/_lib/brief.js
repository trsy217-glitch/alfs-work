// 브리핑 — 하루 2번(아침·저녁) 각자 이름으로, 대표에게는 팀 전체 리포트
import { db, list } from './admin.js'
import { send, appUrl, brief } from './tg.js'
import { briefingFor, eveningFor, teamReport } from '../../shared/work.js'
import { kst, addDays } from '../../shared/time.js'
import { changesFor } from '../../shared/digest.js'
import { jobSections, OPEN_JOB } from '../../shared/jobs.js'

/** 한 사람에게 보낼 브리핑 만들기. kind = morning | evening */
export function reportFor(me, data, kind = 'morning', now = kst()) {
  const b = me.role === 'admin' ? teamReport(data, data.activityToday || [], now, kind)
    : kind === 'evening' ? eveningFor(me, data, data.activityToday || [], now) : briefingFor(me, data, now)
  // AI 비서팀: 담당자별 '바뀐 내용' (예비샵 체크 · 내 고객 변동 · 미네랄 재고 변동)
  const names = Object.fromEntries((data.members || []).map((m) => [m.id, m.name]))
  const more = [...jobSections(data.jobs || [], me.id, (id) => names[id]), ...changesFor(me, data, now.date, kind)]
  if (more.length) {
    b.sections.push(...more)
    b.text += '\n\n' + more.map((s) => [`■ ${s.h}`, ...s.items.map((i) => `· ${i}`)].join('\n')).join('\n\n')
  }
  return b
}

/** 보내기 (예약 작업 또는 텔레그램에서 '오늘'·'저녁'·'리포트' 요청) */
export async function sendBriefing(me, data, kind = 'morning', extra = [], now = kst()) {
  data ||= await loadBriefData(now)
  const b = reportFor(me, data, kind, now)
  for (const x of extra) if (x) { b.sections.push({ h: `── ${x.title} ──`, items: [] }, ...x.sections); b.text += `\n\n${x.text}` }
  return send(me.tgChatId, brief(b, `<a href="${appUrl(me.role === 'admin' ? 'dashboard' : 'today')}">앱에서 열기</a>`))
}

export async function loadBriefData(now = kst()) {
  const d = db()
  const today = now.date
  const startIso = new Date(Date.parse(`${today}T00:00:00+09:00`)).toISOString()
  const [leads, events, members, expenses, contents, activityToday, stock, jobs] = await Promise.all([
    d.collection('leads').get().then(list),
    d.collection('events').where('at', '>=', `${addDays(today, -14)}T00:00`).get().then(list),
    d.collection('members').get().then(list),
    d.collection('expenses').where('month', '>=', addDays(today, -40).slice(0, 7)).get().then(list),
    d.collection('contents').where('status', '==', 'review').get().then(list),
    d.collection('activity').where('at', '>=', startIso).get().then(list),
    d.collection('stock').get().then(list).catch(() => []),
    d.collection('jobs').where('status', 'in', OPEN_JOB).get().then(list).catch(() => []),
  ])
  return { leads, events, members, expenses, contents, activityToday, stock, jobs }
}
