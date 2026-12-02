// AI 비서팀 매일 알림 — 예비샵 체크 · 내 고객 변동 · 미네랄 재고 변동
import test from 'node:test'
import assert from 'node:assert/strict'
import { changesFor, trialItems, stockChangesToday } from '../shared/digest.js'
import { trialDay, trialDue, OPEN_STAGES, STAGE } from '../shared/constants.js'

const today = '2026-12-01'
const at = (d, t = '10:00') => new Date(Date.parse(`${d}T${t}:00+09:00`)).toISOString()
const members = [{ id: 'boss', name: '이소영', role: 'admin' }, { id: 'tl', name: '박팀장', role: 'lead' }, { id: 'sa', name: '이자원', role: 'sales' }]
const leads = [
  { id: 'a', name: '상수 웰니스룸', stage: 'trial', leadId: 'tl', salesId: 'sa', trial: { type: 'consign', start: '2026-11-28', checks: { 1: { via: 'kakao' }, 2: { via: 'phone' } } } },
  { id: 'b', name: '망원 카페', stage: 'trial', leadId: 'tl', trial: { type: 'trial', start: '2026-11-20', checks: {} } },
  { id: 'c', name: '연남 필라테스', stage: 'nego', salesId: 'sa' },
]
const stock = [
  { id: 's1', kind: 'in', item: '오륜미네랄 1,000ml', qty: 300, by: 'boss', createdBy: 'boss', createdAt: at('2026-11-20'), paid: true, paidAt: '2026-11-20' },
  { id: 's2', kind: 'out', item: '오륜미네랄 1,000ml', qty: 6, party: '상수 웰니스룸', by: 'tl', createdBy: 'tl', createdAt: at(today), paid: false },
  { id: 's3', kind: 'out', item: '오륜미네랄 1,000ml', qty: 10, by: 'sa', createdBy: 'sa', createdAt: at('2026-11-25'), paid: true, paidAt: today },
]
const activityToday = [{ leadId: 'c', leadName: '연남 필라테스', type: 'note', by: 'boss', at: at(today), text: '가격 다시 제안' }, { leadId: 'c', type: 'call', by: 'sa', at: at(today) }]

test('예비샵 일차·남은 체크 (시작일 = 1일차, 7일까지)', () => {
  assert.equal(trialDay(leads[0], today), 4)
  assert.deepEqual(trialDue(leads[0], today), [3, 4])
  assert.equal(trialDay(leads[1], today), 12)
  assert.deepEqual(trialDue(leads[1], today), [1, 2, 3, 4, 5, 6, 7])
  assert.ok(OPEN_STAGES.includes('trial'))
  assert.equal(STAGE.undecided.n, '미결')
})

test('팀장에게: 오늘 체크 + 빠진 날, 7일 지나면 마무리 안내', () => {
  const items = trialItems(leads, today, 'tl')
  assert.equal(items.length, 2)
  assert.match(items[0], /상수 웰니스룸 · 위탁 4일차 — 4일차 체크 · 빠진 날 3일차/)
  assert.match(items[1], /망원 카페 · 체험 7일 끝 — 파트너샵 또는 미결로 마무리/)
  assert.equal(trialItems(leads, today, 'sa').length, 0)
})

test('오늘 바뀐 재고: 새로 적은 것 + 오늘 결제로 바뀐 것', () => {
  const ch = stockChangesToday(stock, today)
  assert.deepEqual(ch.map((e) => e.id), ['s3', 's2'])
  assert.equal(ch.find((e) => e.id === 's3').fresh, false)
})

test('담당자별 저녁 묶음', () => {
  const data = { leads, members, activityToday, stock }
  const tl = changesFor(members[1], data, today)
  assert.deepEqual(tl.map((s) => s.h), ['예비샵 체크 2곳', '미네랄 재고 변동 1건'])
  assert.match(tl[1].items[0], /출고 6개 · 오륜미네랄 1,000ml · 상수 웰니스룸 · 미결제 · 담당 박팀장/)
  assert.match(tl[1].items.at(-1), /지금 재고 · 오륜미네랄 1,000ml 284개/)

  const sa = changesFor(members[2], data, today)
  assert.deepEqual(sa.map((s) => s.h), ['내 고객 · 오늘 바뀐 내용 1건', '미네랄 재고 변동 1건'])
  assert.match(sa[0].items[0], /메모 · 연남 필라테스 — 가격 다시 제안 \(이소영\) · 지금 계약 협의/)
  assert.match(sa[1].items[0], /오늘 결제 처리/)

  const boss = changesFor(members[0], data, today)
  assert.deepEqual(boss.map((s) => s.h), ['예비샵 체크 2곳', '미네랄 재고 변동 2건'])

  // 아침에는 예비샵 체크만
  assert.deepEqual(changesFor(members[1], data, today, 'morning').map((s) => s.h), ['예비샵 체크 2곳'])
})
