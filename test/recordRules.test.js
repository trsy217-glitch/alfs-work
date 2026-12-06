// 영업 전화·미팅 기록 규칙
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkCall, checkMeet, callText, meetText, consultSummary } from '../shared/recordRules.js'

test('통화: 통화 완료면 누구·관심도·핵심 15자·다음 행동 필수', () => {
  assert.equal(checkCall({ result: 'talked', text: '' }).errors.length, 4)
  const ok = { result: 'talked', who: 'owner', interest: 'high', nextAction: 'book', text: '회원 대상 시음 행사에 관심이 많음, 가격 질문' }
  assert.deepEqual(checkCall(ok).errors, [])
  assert.match(checkCall({ ...ok, nextAction: 'recall' }).errors[0], /다시 통화할 날짜/)
  assert.match(checkCall({ ...ok, text: '관심 있음' }).errors[0], /15자 이상/)
})

test('통화: 부재중은 내용 없어도 되고, 관심 없음은 이유 필수', () => {
  assert.deepEqual(checkCall({ result: 'noanswer', text: '' }).errors, [])
  assert.match(checkCall({ result: 'reject', text: '' }).errors[0], /이유/)
  assert.deepEqual(checkCall({ result: 'reject', why: 'price' }).errors, [])
})

test('미팅 = 고객 상담기록: 만난 사람·결정권자·고민·제안·반응·가능성·다음 할 일 필수', () => {
  assert.equal(checkMeet({ next: 'booked', who: [], text: '' }).errors.length, 7)
  const ok = { next: 'nego', who: ['owner'], decider: 'self', need: '재방문 손님에게 팔 상품이 없다', reaction: 'good', chance: 'high', text: '체험 키트와 진열 예시를 보여줌. 회원 대상 시음 행사에 관심', todo: '견적서 보내기', due: '2026-12-09' }
  assert.deepEqual(checkMeet(ok).errors, [])
  assert.deepEqual(checkMeet(ok).warns, [])
  assert.equal(checkMeet({ ...ok, due: '' }).warns.length, 1) // 기한 없으면 안내만
  const hold = { ...ok, next: 'hold', todo: '' }
  assert.match(checkMeet(hold).errors[0], /보류 이유/)
  assert.deepEqual(checkMeet({ ...hold, why: '연말까지 결정 보류' }).errors, [])
})

test('상담 요약 (고객 카드)', () => {
  const c = consultSummary({ who: ['owner'], decider: 'joint', need: ' 재방문 상품 ', concerns: ['price'], timing: 'month', chance: 'mid', todo: '견적서', due: '2026-12-09' }, 'T')
  assert.equal(c.need, '재방문 상품'); assert.equal(c.decider, 'joint'); assert.deepEqual(c.concerns, ['price']); assert.equal(c.at, 'T')
})

test('효능·질병 약속 표현은 주의(막지는 않음)', () => {
  const r = checkCall({ result: 'talked', who: 'owner', interest: 'mid', nextAction: 'send', text: '당뇨에 좋다고 하니 관심 보임, 자료 보내기로' })
  assert.deepEqual(r.errors, [])
  assert.equal(r.warns.length, 1)
})

test('기록 본문 형식', () => {
  assert.equal(callText({ who: 'owner', interest: 'high', nextAction: 'book', text: ' 시음 행사 관심 ' }), '[원장·대표 · 관심 높음 · 다음: 미팅 예약]\n시음 행사 관심')
  assert.equal(meetText({ who: ['owner', 'manager'], decider: 'self', reaction: 'good', chance: 'high', timing: 'month', situation: '30대 여성 회원 위주', need: '재방문 상품', text: '진열 위치 확인', concerns: ['price', 'space'], concern: '회원가보다 비쌈', budget: '체험 6병 후 20병', todo: '견적서', due: '2026-12-09', next: 'nego' }),
    '[원장·대표·실장·매니저(본인이 결정) · 반응 긍정 · 가능성 높음 · 결정 이번 달]\n■ 매장 현황: 30대 여성 회원 위주\n■ 고민·원하는 것: 재방문 상품\n■ 제안·반응: 진열 위치 확인\n■ 걱정: 가격·마진, 진열 공간 — 회원가보다 비쌈\n■ 조건: 체험 6병 후 20병\n■ 다음 할 일: 견적서 (12/09까지)')
})
