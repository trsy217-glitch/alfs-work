// 개인비서(직원마다 1명) + 대표비서 — 규칙으로 뼈대를 만들고, 서버에 AI 키가 있으면 '비서 한마디'를 덧붙임
//   1) 어제 업무 브리핑  — 어제 업무일지(없으면 어제 기록)
//   2) 오늘 체크         — 일정·할 일 · 지금 수행할 것 · 다른 사람에게 알릴 것
//   3) 주간 브리핑       — 일요일 아침, 지난 7일 모아서
// 대표비서: 모든 개인비서 보고를 모아 대표에게, '알릴 것'은 받는 사람 각자의 브리핑에 넣어 전달
import { addDays } from './time.js'
import { JCAT, JCATS } from './journal.js'
import { buildTasks, isMine } from './work.js'

const KIND_N = { create: '발굴', call: '통화', book: '미팅 예약', meet: '미팅', contract: '계약', trial: '예비샵', manage: '관리', order: '주문', note: '메모' }

// '알릴 것' 받는 사람 고르기 — 이름이 나오면 그 사람, 아니면 낱말로 담당 역할, 그래도 없으면 대표
const ROUTES = [
  [/재고|출고|입고|택배|송장|정산|영수증|비용|매출|매입|세금/, ['admin']],
  [/예비샵|체험|위탁/, ['lead', 'admin']],
  [/파트너샵|재발주|재주문/, ['manager', 'sales']],
  [/미팅|고객|상담|계약|영업|견적|제안/, ['sales', 'lead']],
  [/발굴|통화|TM|콜/, ['tm']],
  [/인스타|유튜브|블로그|콘텐츠|촬영|홍보|SNS/i, ['admin']],
]
export function tellTargets(text = '', me, members = []) {
  const others = members.filter((m) => m.id !== me.id && m.role !== 'pending')
  const named = others.filter((m) => m.name && (text.includes(m.name) || (m.name.length === 3 && text.includes(m.name.slice(1)))))
  if (named.length) return named
  for (const [re, roles] of ROUTES) if (re.test(text)) { const hit = others.filter((m) => roles.includes(m.role)); if (hit.length) return hit }
  return others.filter((m) => m.role === 'admin')
}

const line = (h, items) => (items.length ? [`■ ${h}`, ...items.map((i) => `· ${i}`)].join('\n') : '')

/** 직원 한 명의 하루 보고 */
export function dailyFor(me, data, now) {
  const today = now.date, y = addDays(today, -1)
  const journals = data.journals || []
  const jy = journals.find((j) => j.uid === me.id && j.date === y)
  // 1) 어제
  let yItems = [], counts = {}
  if (jy) { yItems = (jy.items || []).filter((i) => i.done).map((i) => `[${JCAT[i.cat]?.n || '기타'}] ${i.text}`); counts = jy.counts || {} } else {
    const acts = (data.activity || []).filter((a) => a.by === me.id && String(a.at).slice(0, 10) === y)
    yItems = acts.map((a) => `${a.leadName || ''} ${KIND_N[a.type] || '기록'}${a.text ? ` — ${String(a.text).slice(0, 50)}` : ''}`.trim())
  }
  const doneJobs = (data.jobs || []).filter((j) => j.to === me.id && j.status === 'done' && String(j.doneAt || j.updatedAt || '').slice(0, 10) === y).map((j) => `업무 완료 · ${j.title}`)
  yItems = [...yItems, ...doneJobs].slice(0, 12)

  // 2) 오늘
  const tasks = buildTasks(data.leads || [], data.events || []).filter((t) => isMine(t, me.id) && !t.done && t.day <= today)
  const late = tasks.filter((t) => t.day < today)
  const todays = tasks.filter((t) => t.day === today)
  const schedule = todays.map((t) => `${t.at.slice(11, 16) || '오늘'} ${t.title}${t.lead?.name && !t.title.includes(t.lead.name) ? ` · ${t.lead.name}` : ''}`)
  const myJobs = (data.jobs || []).filter((j) => j.to === me.id && ['todo', 'doing'].includes(j.status))
  const todo = [
    ...(jy?.tomorrow ? String(jy.tomorrow).split(/\n|·|;/).map((x) => x.trim()).filter(Boolean).map((x) => `(어제 적은 내일 할 일) ${x}`) : []),
    ...myJobs.map((j) => `맡은 업무 · ${j.title}${j.due ? ` (~${j.due.slice(5).replace('-', '/')})` : ''}`),
  ]
  // 지금 수행할 것: 밀린 일 → 오늘 첫 일정 → 기한 임박 업무 순으로 3개
  const doNow = [
    ...late.slice(0, 2).map((t) => `밀린 일 먼저: ${t.title}${t.lead?.name ? ` · ${t.lead.name}` : ''}`),
    ...todays.slice(0, 1).map((t) => `${t.at.slice(11, 16)} 일정 준비: ${t.title}`),
    ...myJobs.filter((j) => j.due && j.due <= addDays(today, 1)).slice(0, 1).map((j) => `기한 임박 업무: ${j.title}`),
  ].slice(0, 3)
  // 다른 사람에게 알릴 것
  const tell = []
  if (jy?.issue) for (const t of tellTargets(jy.issue, me, data.members)) tell.push({ to: t.id, toName: t.name, text: jy.issue.slice(0, 200) })
  for (const j of (data.jobs || []).filter((x) => x.by === me.id && !String(x.to).startsWith('ai:') && x.to !== me.id && x.status === 'todo' && x.due && x.due <= today)) {
    const t = (data.members || []).find((m) => m.id === j.to)
    if (t) tell.push({ to: t.id, toName: t.name, text: `오늘 기한인 맡긴 업무: ${j.title}` })
  }

  const sections = [
    { h: `어제 한 일 ${yItems.length}건${jy ? '' : ' (일지 없음 · 기록 기준)'}`, items: yItems.length ? yItems : ['기록이 없어요 — 업무일지를 써 주세요'] },
    { h: `오늘 일정 ${schedule.length}건`, items: schedule.length ? schedule : ['잡힌 일정 없음'] },
    ...(todo.length ? [{ h: '오늘 할 일', items: todo.slice(0, 8) }] : []),
    ...(doNow.length ? [{ h: '지금 수행할 것', items: doNow }] : []),
    ...(tell.length ? [{ h: '다른 사람에게 알릴 것 (대표비서가 전달)', items: tell.map((t) => `${t.toName}님께 · ${t.text}`) }] : []),
  ]
  const cats = JCATS.filter((c) => counts[c.k]).map((c) => `${c.n} ${counts[c.k]}`).join(' · ')
  const title = `개인비서 · ${me.name}님 ${today.slice(5).replace('-', '/')}`
  return { kind: 'daily', uid: me.id, name: me.name, date: today, title, counts, cats, tell, late: late.length, sections, text: [title, ...sections.map((s) => line(s.h, s.items))].filter(Boolean).join('\n\n') }
}

/** 직원 한 명의 주간 (지난 7일) */
export function weeklyFor(me, data, now) {
  const from = addDays(now.date, -7), to = addDays(now.date, -1)
  const js = (data.journals || []).filter((j) => j.uid === me.id && j.date >= from && j.date <= to)
  const counts = {}; js.forEach((j) => Object.entries(j.counts || {}).forEach(([k, n]) => { counts[k] = (counts[k] || 0) + n }))
  const acts = (data.activity || []).filter((a) => a.by === me.id && String(a.at).slice(0, 10) >= from && String(a.at).slice(0, 10) <= to)
  const by = (t) => acts.filter((a) => a.type === t).length
  const jobsDone = (data.jobs || []).filter((j) => j.to === me.id && j.status === 'done' && String(j.doneAt || '').slice(0, 10) >= from).length
  const next = buildTasks(data.leads || [], data.events || []).filter((t) => isMine(t, me.id) && !t.done && t.day >= now.date && t.day <= addDays(now.date, 6))
  const issues = js.filter((j) => j.issue).map((j) => `${j.date.slice(5).replace('-', '/')} ${j.issue.slice(0, 80)}`)
  const sections = [
    { h: `지난 7일 (${from.slice(5).replace('-', '/')}~${to.slice(5).replace('-', '/')})`, items: [`업무일지 ${js.length}일 작성`, `통화 ${by('call')} · 미팅 예약 ${by('book')} · 미팅 ${by('meet')} · 계약 ${by('contract')} · 관리 ${by('manage')}`, `맡은 업무 완료 ${jobsDone}건`] },
    { h: '분류별 한 일', items: JCATS.filter((c) => counts[c.k]).map((c) => `${c.n} ${counts[c.k]}건`).concat(Object.keys(counts).length ? [] : ['일지가 없어요']) },
    ...(issues.length ? [{ h: '이번 주 공유·이슈', items: issues.slice(0, 6) }] : []),
    { h: `다음 7일 일정 ${next.length}건`, items: next.slice(0, 10).map((t) => `${t.day.slice(5).replace('-', '/')} ${t.at.slice(11, 16)} ${t.title}`).concat(next.length ? [] : ['잡힌 일정 없음']) },
  ]
  const title = `주간 브리핑 · ${me.name}님 (일요일)`
  return { kind: 'weekly', uid: me.id, name: me.name, date: now.date, title, counts, tell: [], sections, text: [title, ...sections.map((s) => line(s.h, s.items))].join('\n\n') }
}

/** 대표비서 — 모든 개인비서 보고를 모아 대표에게 + 알릴 것 전달 목록 */
export function ceoDigest(reports, now) {
  const rows = reports.map((r) => `${r.name} · 어제 ${r.sections[0]?.items?.[0]?.startsWith('기록이 없어요') ? 0 : r.sections[0]?.items?.length || 0}건 · 오늘 일정 ${r.sections[1]?.items?.[0] === '잡힌 일정 없음' ? 0 : r.sections[1]?.items?.length || 0}건${r.late ? ` · 밀린 일 ${r.late}` : ''}${r.cats ? ` (${r.cats})` : ''}`)
  const tells = reports.flatMap((r) => r.tell.map((t) => `${r.name} → ${t.toName}: ${t.text}`))
  const noJournal = reports.filter((r) => String(r.sections[0]?.h || '').includes('일지 없음')).map((r) => r.name)
  const sections = [
    { h: `직원 ${reports.length}명 개인비서 보고`, items: rows },
    ...(tells.length ? [{ h: '직원끼리 알릴 것 (각자에게 전달함)', items: tells }] : []),
    ...(noJournal.length ? [{ h: '어제 업무일지 안 쓴 사람', items: [noJournal.join(' · ')] }] : []),
  ]
  const title = `대표비서 · 팀 보고 ${now.date.slice(5).replace('-', '/')}`
  return { kind: 'ceo', title, sections, text: [title, ...sections.map((s) => line(s.h, s.items))].join('\n\n') }
}

/** 받는 사람별 '동료가 알려요' */
export function inbox(reports) {
  const m = {}
  for (const r of reports) for (const t of r.tell) (m[t.to] ||= []).push(`${r.name}님 · ${t.text}`)
  return m
}
