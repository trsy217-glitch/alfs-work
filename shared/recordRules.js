// 영업 전화·미팅 기록 규칙 — 앱 입력 창이 이 규칙으로 막고(필수) 알려 줍니다(주의).
// 목적: 누가 봐도 다음 사람이 이어받을 수 있는 기록. 담당이 바뀌어도, AI 비서가 요약해도 빠지는 게 없게.
//
// 통화 기록
//   1. 누구와 통화했나 (원장·실장·직원·기타)          — 통화 완료·다시 연락 요청이면 필수
//   2. 관심도 (높음·보통·낮음)                       — 통화 완료면 필수
//   3. 핵심 내용 15자 이상                           — 통화 완료·다시 연락 요청이면 필수
//   4. 다음 행동 (미팅 예약·다시 통화·자료 보내기·마무리) — 통화 완료면 필수
//   5. '관심 없음'이면 이유 필수
// 미팅 기록 = '고객 상담기록' 틀 (상담일지 + BANT·디스커버리 노트에서 핵심만)
//   1. 상담 개요: 만난 사람 · 결정권자 여부              — 필수
//   2. 매장 현황: 고객층·지금 파는 것·운영 상황          — 선택
//   3. 고객 고민·원하는 것 (고객이 한 말 그대로) 10자 이상 — 필수
//   4. 제안한 내용 · 고객 반응 (긍정·보통·부정) 20자 이상  — 필수
//   5. 걱정·반대 의견 (가격·공간·재고 등)                — 있으면
//   6. 구매 조건: 첫 발주 규모 감 · 결정 시점             — 선택 (시점은 고르기)
//   7. 계약 가능성 (높음·보통·낮음)                      — 필수
//   8. 합의·다음 단계: 할 일 + 기한 — 보류·무산이면 대신 이유 — 필수
// 공통 주의 (막지는 않음): 효능·질병 약속 표현, 금액·공급가를 기록 대신 '상담 시 안내'로

export const WHO = [{ k: 'owner', n: '원장·대표' }, { k: 'manager', n: '실장·매니저' }, { k: 'staff', n: '직원' }, { k: 'other', n: '기타' }]
export const INTEREST = [{ k: 'high', n: '높음' }, { k: 'mid', n: '보통' }, { k: 'low', n: '낮음' }]
export const REACTION = [{ k: 'good', n: '긍정' }, { k: 'mid', n: '보통' }, { k: 'bad', n: '부정' }]
export const CALL_NEXT = [{ k: 'book', n: '미팅 예약' }, { k: 'recall', n: '다시 통화' }, { k: 'send', n: '자료·샘플 보내기' }, { k: 'close', n: '마무리' }]
export const DECIDER = [{ k: 'self', n: '본인이 결정' }, { k: 'joint', n: '함께 결정' }, { k: 'other', n: '다른 사람이 결정' }]
export const CONCERNS = [{ k: 'price', n: '가격·마진' }, { k: 'space', n: '진열 공간' }, { k: 'stock', n: '재고 부담' }, { k: 'demand', n: '손님 반응' }, { k: 'trust', n: '제품 신뢰' }, { k: 'time', n: '운영 여유' }]
export const TIMING = [{ k: 'week', n: '이번 주' }, { k: 'month', n: '이번 달' }, { k: 'later', n: '다음 달 이후' }, { k: 'unknown', n: '미정' }]
export const CHANCE = [{ k: 'high', n: '높음' }, { k: 'mid', n: '보통' }, { k: 'low', n: '낮음' }]
export const REJECT_WHY = [{ k: 'price', n: '가격 부담' }, { k: 'has', n: '이미 거래처 있음' }, { k: 'need', n: '필요 없음' }, { k: 'busy', n: '바빠서 거절' }, { k: 'other', n: '기타' }]

const N = (list) => Object.fromEntries(list.map((o) => [o.k, o.n]))
export const WHO_N = N(WHO), INTEREST_N = N(INTEREST), REACTION_N = N(REACTION), CALL_NEXT_N = N(CALL_NEXT), REJECT_WHY_N = N(REJECT_WHY)
export const DECIDER_N = N(DECIDER), CONCERNS_N = N(CONCERNS), TIMING_N = N(TIMING), CHANCE_N = N(CHANCE)

export const MIN_CALL = 15
export const MIN_NEED = 10
export const MIN_MEET = 20

export const CALL_RULE_TEXT = `통화 기록 규칙 · ① 누구와 ② 관심도 ③ 핵심 내용 ${MIN_CALL}자 이상 ④ 다음 행동 (관심 없음이면 이유)`
export const MEET_RULE_TEXT = `고객 상담기록 · 필수: 만난 사람·결정권자 / 고객 고민 ${MIN_NEED}자 / 제안·반응 ${MIN_MEET}자 / 계약 가능성 / 다음 단계(할 일·기한, 보류·무산이면 이유)`

// 고객에게 해서는 안 되는 약속 (식품표시광고법) — 기록에 보이면 주의를 띄움
const RISKY = /(치료|완치|낫는|낫게|효능\s*보장|효과\s*보장|병이\s*없어|약\s*대신|암\s*예방|혈압이?\s*내려|당뇨)/

const len = (s) => String(s || '').replace(/\s/g, '').length

/** 통화 기록 점검 → { errors[], warns[] } */
export function checkCall(r) {
  const errors = [], warns = []
  const spoke = r.result === 'talked' || r.result === 'callback'
  if (spoke && !r.who) errors.push('누구와 통화했는지 골라 주세요.')
  if (r.result === 'talked' && !r.interest) errors.push('관심도를 골라 주세요.')
  if (spoke && len(r.text) < MIN_CALL) errors.push(`핵심 내용을 ${MIN_CALL}자 이상 적어 주세요. (지금 ${len(r.text)}자)`)
  if (r.result === 'talked' && !r.nextAction) errors.push('다음 행동을 골라 주세요.')
  if (r.result === 'talked' && r.nextAction === 'recall' && !r.nextCall) errors.push('다시 통화할 날짜·시간을 정해 주세요.')
  if (r.result === 'reject' && !r.why) errors.push('관심 없는 이유를 골라 주세요.')
  if (RISKY.test(r.text || '')) warns.push('효능·질병을 약속하는 표현이 보여요. 고객에게 그렇게 말하지 않았는지 확인하고, 기록은 사실 위주로 남겨 주세요.')
  return { errors, warns }
}

/** 미팅(고객 상담기록) 점검 */
export function checkMeet(r) {
  const errors = [], warns = []
  if (!r.who?.length) errors.push('만난 사람을 골라 주세요.')
  if (!r.decider) errors.push('결정권자가 누구인지 골라 주세요.')
  if (len(r.need) < MIN_NEED) errors.push(`고객 고민·원하는 것을 ${MIN_NEED}자 이상 적어 주세요.`)
  if (!r.reaction) errors.push('고객 반응을 골라 주세요.')
  if (len(r.text) < MIN_MEET) errors.push(`제안한 내용·고객 반응을 ${MIN_MEET}자 이상 적어 주세요. (지금 ${len(r.text)}자)`)
  if (!r.chance) errors.push('계약 가능성을 골라 주세요.')
  const closing = r.next === 'hold' || r.next === 'lost'
  if (closing && !String(r.why || '').trim()) errors.push(`${r.next === 'hold' ? '보류' : '무산'} 이유를 적어 주세요.`)
  if (!closing && !String(r.todo || '').trim()) errors.push('합의한 다음 할 일을 적어 주세요.')
  if (!closing && r.todo && !r.due && !r.apptAt) warns.push('다음 할 일의 기한을 정해 두면 브리핑에서 챙겨 드려요.')
  if (RISKY.test(`${r.text || ''} ${r.need || ''} ${r.concern || ''}`)) warns.push('효능·질병을 약속하는 표현이 보여요. 고객에게 그렇게 말하지 않았는지 확인하고, 기록은 사실 위주로 남겨 주세요.')
  return { errors, warns }
}

/** 고객 카드에 남길 상담 요약 (가장 최근 미팅) */
export function consultSummary(r, at) {
  return {
    at, who: r.who || [], decider: r.decider || '', reaction: r.reaction || '', chance: r.chance || '', timing: r.timing || '',
    need: String(r.need || '').trim().slice(0, 200), concerns: r.concerns || [], concern: String(r.concern || '').trim().slice(0, 200),
    budget: String(r.budget || '').trim().slice(0, 60), situation: String(r.situation || '').trim().slice(0, 200),
    todo: String(r.todo || '').trim().slice(0, 120), due: r.due || '',
  }
}

/** 기록 본문 — 머리줄 + 항목 (기존 기록창·텔레그램·AI 요약에 그대로 쓰임) */
export function callText(r) {
  const head = [r.who && WHO_N[r.who], r.interest && `관심 ${INTEREST_N[r.interest]}`, r.nextAction && `다음: ${CALL_NEXT_N[r.nextAction]}`, r.why && `이유: ${REJECT_WHY_N[r.why]}`].filter(Boolean)
  return [head.length ? `[${head.join(' · ')}]` : '', String(r.text || '').trim()].filter(Boolean).join('\n')
}

export function meetText(r) {
  const who = (r.who || []).map((k) => WHO_N[k]).join('·')
  const head = [who && `${who}${r.decider ? `(${DECIDER_N[r.decider]})` : ''}`, r.reaction && `반응 ${REACTION_N[r.reaction]}`, r.chance && `가능성 ${CHANCE_N[r.chance]}`, r.timing && `결정 ${TIMING_N[r.timing]}`].filter(Boolean)
  const t = (v) => String(v || '').trim()
  const concerns = [(r.concerns || []).map((k) => CONCERNS_N[k]).join(', '), t(r.concern)].filter(Boolean).join(' — ')
  const due = r.due ? ` (${r.due.slice(5).replace('-', '/')}까지)` : ''
  return [
    head.length ? `[${head.join(' · ')}]` : '',
    t(r.situation) && `■ 매장 현황: ${t(r.situation)}`,
    t(r.need) && `■ 고민·원하는 것: ${t(r.need)}`,
    t(r.text) && `■ 제안·반응: ${t(r.text)}`,
    concerns && `■ 걱정: ${concerns}`,
    t(r.budget) && `■ 조건: ${t(r.budget)}`,
    t(r.todo) && `■ 다음 할 일: ${t(r.todo)}${due}`,
    t(r.why) && `■ ${r.next === 'hold' ? '보류' : '무산'} 이유: ${t(r.why)}`,
  ].filter(Boolean).join('\n')
}
