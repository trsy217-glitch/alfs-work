// 부서 총괄 에이전트 (규칙) — 아침 브리핑에 붙음
//   영업부총괄: 진행 상황(단계별) 정리 + 다음 스텝
//   물류(재고·정산): 남은 재고 · 안전재고 경고 · 미결제 출고/입고
import { STAGE, OPEN_STAGES, trialDay, TRIAL_DAYS } from './constants.js'
import { stockLevels } from './stock.js'
import { daysBetween } from './time.js'

const NEXT = {
  new: '첫 통화', called: '다시 통화해 미팅 잡기', booked: '미팅 준비 (준비 메모 확인)', met: '제안서·견적 보내고 결정 시점 확인',
  nego: '계약 조건 마무리', trial: '예비샵 체크 (카톡·전화)',
}

export function salesDigest(leads = [], now, nameOf = () => '') {
  const open = leads.filter((l) => OPEN_STAGES.includes(l.stage))
  const counts = OPEN_STAGES.map((k) => `${STAGE[k].n} ${open.filter((l) => l.stage === k).length}`).join(' · ')
  const won7 = leads.filter((l) => l.stage === 'won' && l.contract?.date && daysBetween(l.contract.date, now.date) <= 7).length
  const last = (l) => String(l.lastAt || l.updatedAt || l.createdAt || '').slice(0, 10)
  const stale = open.filter((l) => last(l) && daysBetween(last(l), now.date) >= 7).sort((a, b) => last(a).localeCompare(last(b)))
  const pri = { nego: 0, trial: 1, met: 2, booked: 3, called: 4, new: 5 }
  const next = open.slice().sort((a, b) => (pri[a.stage] - pri[b.stage]) || last(a).localeCompare(last(b))).slice(0, 8).map((l) => {
    const owner = nameOf(l.salesId || l.leadId || l.tmId)
    const t = l.stage === 'trial' ? `예비샵 ${Math.min(trialDay(l, now.date), TRIAL_DAYS)}일차 체크` : l.consult?.todo || NEXT[l.stage]
    return `${l.name} (${STAGE[l.stage].n}) → ${t}${owner ? ` · ${owner}` : ''}`
  })
  const sections = [
    { h: `진행 중 ${open.length}곳 · 최근 7일 계약 ${won7}곳`, items: [counts] },
    { h: '다음 스텝', items: next.length ? next : ['진행 중인 고객이 없어요'] },
    ...(stale.length ? [{ h: `7일 넘게 멈춘 고객 ${stale.length}곳`, items: stale.slice(0, 6).map((l) => `${l.name} · ${STAGE[l.stage].n} · 마지막 ${last(l).slice(5).replace('-', '/')}`) }] : []),
  ]
  return { title: '영업부총괄 · 진행 상황', sections, text: ['영업부총괄 · 진행 상황', ...sections.map((s) => [`■ ${s.h}`, ...s.items.map((i) => `· ${i}`)].join('\n'))].join('\n\n') }
}

export function opsDigest(stock = [], safety = 10) {
  const lv = stockLevels(stock)
  const low = lv.filter((x) => x.left < safety)
  const unpaidOut = stock.filter((s) => s.kind === 'out' && s.paid === false)
  const unpaidIn = stock.filter((s) => s.kind === 'in' && s.paid === false)
  const sum = (a) => a.reduce((n, s) => n + (Number(s.amount) || 0), 0)
  const sections = [
    { h: '남은 재고', items: lv.length ? lv.map((x) => `${x.item} ${x.left}${x.left < safety ? ` ⚠ 안전재고(${safety}) 미만` : ''}`) : ['재고 기록이 없어요'] },
    ...(unpaidOut.length ? [{ h: `미결제 출고 ${unpaidOut.length}건 · ${sum(unpaidOut).toLocaleString('ko-KR')}원 (받을 돈)`, items: unpaidOut.slice(0, 6).map((s) => `${s.date} ${s.party || ''} ${s.qty}병`) }] : []),
    ...(unpaidIn.length ? [{ h: `미결제 입고 ${unpaidIn.length}건 · ${sum(unpaidIn).toLocaleString('ko-KR')}원 (줄 돈)`, items: unpaidIn.slice(0, 4).map((s) => `${s.date} ${s.party || ''} ${s.qty}병`) }] : []),
  ]
  return { title: '물류 · 재고와 정산', low: low.length, sections, text: ['물류 · 재고와 정산', ...sections.map((s) => [`■ ${s.h}`, ...s.items.map((i) => `· ${i}`)].join('\n'))].join('\n\n') }
}
