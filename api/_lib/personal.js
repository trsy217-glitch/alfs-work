// 개인비서(직원마다) + 대표비서 — 매일 아침 브리핑 안에, 일요일 아침엔 주간 브리핑을 따로
// 보고는 secReports/{uid}_{날짜}_{daily|weekly|ceo} 에 남고(본인·대표만 읽음), 앱 '대표실 > 오늘'에서도 보여요.
// 기존 자료는 읽기만 합니다.
import { db, iso, list, agentOn, logRun } from './admin.js'
import { ask, hasAI } from './ai.js'
import { loadBriefData } from './brief.js'
import { send, esc, appUrl } from './tg.js'
import { dailyFor, weeklyFor, ceoDigest, inbox } from '../../shared/secretary.js'
import { addDays } from '../../shared/time.js'
import { AD_GUIDE } from '../../shared/adRules.js'

export const personalOn = (settings, uid) => agentOn(settings, 'personal') && settings.personal?.[uid]?.on !== false

async function loadData(now) {
  const d = db()
  const base = await loadBriefData(now)
  const since = new Date(Date.parse(`${addDays(now.date, -8)}T00:00:00+09:00`)).toISOString()
  const [activity, journals, jobs] = await Promise.all([
    d.collection('activity').where('at', '>=', since).get().then(list),
    d.collection('journals').where('date', '>=', addDays(now.date, -8)).get().then(list).catch(() => []),
    d.collection('jobs').where('at', '>=', since.slice(0, 10)).get().then(list).catch(() => base.jobs || []),
  ])
  const allJobs = Object.values(Object.fromEntries([...(base.jobs || []), ...jobs].map((j) => [j.id, j])))
  return { ...base, activity, journals, jobs: allJobs }
}

/** 비서 한마디 (AI 있으면) — 오늘 우선순위 2문장 */
async function note(r) {
  if (!hasAI()) return null
  try {
    const prompt = `당신은 알프스(오륜미네랄 총판) 직원 ${r.name}님의 개인비서입니다. 아래 보고를 보고, 오늘 가장 먼저 할 일과 이유를 한국어 2문장 이내로 다정하고 짧게 말하세요. 없는 사실은 만들지 마세요.\n\n${r.text}\n${AD_GUIDE}`
    const { text } = await ask('prep', { text: prompt, maxTokens: 220 })
    return text.replace(/\*\*/g, '').trim().slice(0, 300)
  } catch { return null }
}

/**
 * 보고 만들기 + 저장. 보내기는 하지 않음(아침 브리핑이 함께 보냄)
 * → { byUid: { uid: 브리핑에 붙일 덩어리 }, ceo, reports }
 */
export async function runSecretaries(now, { kind = 'daily', settings = {}, people = null } = {}) {
  const d = db()
  const data = await loadData(now)
  const team = (people || data.members).filter((m) => m.role !== 'pending' && personalOn(settings, m.id))
  const reports = []
  for (const m of team) {
    const r = kind === 'weekly' ? weeklyFor(m, data, now) : dailyFor(m, data, now)
    const n = await note(r)
    if (n) { r.sections.push({ h: '비서 한마디', items: [n] }); r.text += `\n\n■ 비서 한마디\n${n}` }
    reports.push(r)
  }
  // 대표비서: 동료가 알릴 것을 받는 사람 브리핑에 넣음
  const box = inbox(reports)
  for (const r of reports) {
    const got = box[r.uid]
    if (got?.length) { r.sections.push({ h: '동료가 알려요 (대표비서 전달)', items: got }); r.text += `\n\n■ 동료가 알려요 (대표비서 전달)\n${got.map((x) => `· ${x}`).join('\n')}` }
    await d.collection('secReports').doc(`${r.uid}_${r.date}_${r.kind}`).set({ uid: r.uid, name: r.name, kind: r.kind, date: r.date, at: iso(), title: r.title, text: r.text.slice(0, 6000), sections: r.sections, tell: r.tell })
  }
  const ceo = kind === 'daily' && reports.length ? ceoDigest(reports, now) : null
  if (ceo) {
    for (const a of data.members.filter((m) => m.role === 'admin')) {
      await d.collection('secReports').doc(`${a.id}_${now.date}_ceo`).set({ uid: a.id, name: a.name, kind: 'ceo', date: now.date, at: iso(), title: ceo.title, text: ceo.text.slice(0, 6000), sections: ceo.sections, tell: [] })
    }
  }
  const byUid = Object.fromEntries(reports.map((r) => [r.uid, { title: r.title, sections: r.sections, text: r.text }]))
  return { byUid, ceo, reports }
}

/** 일요일 아침 주간 브리핑 — 따로 보냄 */
export async function sendWeekly(now, settings) {
  const { reports } = await runSecretaries(now, { kind: 'weekly', settings })
  const members = Object.fromEntries((await db().collection('members').get()).docs.map((s) => [s.id, s.data()]))
  const sent = []
  for (const r of reports) {
    const chat = members[r.uid]?.tgChatId
    if (!chat) continue
    const body = r.sections.map((s) => `<b>■ ${esc(s.h)}</b>\n${s.items.map((i) => `· ${esc(i)}`).join('\n')}`).join('\n\n')
    const x = await send(chat, `<b>${esc(r.title)}</b>\n\n${body}\n\n<a href="${appUrl('ceo')}">앱에서 열기</a>`).catch(() => null)
    if (x?.ok !== false) sent.push(r.name)
  }
  await logRun('personal', `주간 브리핑 ${sent.length}명 발송`, reports.map((r) => r.name).join(' · '), { engine: hasAI() ? 'Claude + 규칙' : '규칙', day: now.date })
  return sent
}
