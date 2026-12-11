// 업무 배정 — 사무실에서 팀원 또는 AI 비서팀에게 일을 맡김 (앱·서버·브리핑이 함께 씀)
//   jobs/{id} { title, detail, to: 팀원 uid | 'ai:<agent>' | 'ai:auto', agent, leadId, leadName, due,
//               by, at, status: todo|doing|review|done|failed, result, sources[], engine, doneAt, note }
// AI 가 한 결과는 '검토'(review)로 남고, 밖으로 보내거나 확정하는 일은 하지 않습니다 (대표 승인선).

export const JOB_STATUS = {
  todo: { n: '할 일', tone: 'gray' },
  doing: { n: '진행 중', tone: 'blue' },
  review: { n: '검토 대기', tone: 'violet' },
  done: { n: '완료', tone: 'green' },
  failed: { n: '다시 맡기기', tone: 'red' },
}
export const OPEN_JOB = ['todo', 'doing', 'review']

// AI 비서팀 별명 (세 번째 조직도: 1호 알파 총괄 · 2호 코디 영업 · 3호 매니저 마케팅)
export const AI_NICK = { secretary: '알파', sales: '코디', marketing: '매니저', scout: '발굴', shop: '샵관리', finance: '정산', stock: '재고' }

// 'AI 알파에게 (자동 배정)' 일 때 맡을 에이전트 — 제목·내용의 낱말로 고름
const ROUTE = [
  ['marketing', /블로그|인스타|콘텐츠|유튜브|홍보|릴스|게시|카드뉴스|광고|SNS|숏폼|상세페이지/i],
  ['stock', /재고|입고|출고|병 수|재고량|택배|송장|물류/],
  ['finance', /비용|정산|영수증|세무|수당|매출|매입|장부/],
  ['shop', /재발주|파트너샵|관리 방문|재주문/],
  ['scout', /발굴|리스트|통화 대상|콜|TM|전화할|타깃|타겟/],
  ['sales', /제안서|견적|미팅|계약|상담|영업|설득|반론|스크립트|예비샵|체험/],
]
export function routeJob(text = '') {
  for (const [k, re] of ROUTE) if (re.test(text)) return k
  return 'secretary'
}
export const isAiJob = (j) => String(j?.to || '').startsWith('ai:')
export const jobAgent = (j) => (j?.agent || (isAiJob(j) && j.to !== 'ai:auto' ? j.to.slice(3) : null))

/** 이 사람이 처리할 일 (맡은 일 + 내가 AI 에 맡겨 검토 기다리는 일) */
export function jobsFor(jobs = [], uid) {
  return {
    mine: jobs.filter((j) => j.to === uid && ['todo', 'doing'].includes(j.status)),
    review: jobs.filter((j) => j.by === uid && isAiJob(j) && j.status === 'review'),
  }
}

/** 브리핑 한 덩어리 */
export function jobSections(jobs = [], uid, nameOf = () => '') {
  const { mine, review } = jobsFor(jobs, uid)
  const out = []
  if (mine.length) out.push({ h: `맡은 업무 ${mine.length}건`, items: mine.slice(0, 8).map((j) => `${j.title}${j.due ? ` (~${j.due.slice(5).replace('-', '/')})` : ''} · ${nameOf(j.by) || '팀'} 배정`) })
  if (review.length) out.push({ h: `AI 비서팀 결과 검토 ${review.length}건`, items: review.slice(0, 6).map((j) => `${AI_NICK[j.agent] || 'AI'} · ${j.title}`) })
  return out
}
