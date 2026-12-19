// 업무일지 4칸 · 직원별 시트 탭 · 영업부 전달
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { journalRow, journalLines, journalItems, journalTabs, SHEET_HEAD } from '../shared/journal.js'
import { handoffs, pendingFor, salesTeam } from '../shared/handoff.js'

test('업무일지 4칸 → 시트 한 줄씩 (구분 · 상태 · 일정 · 참고사항)', () => {
  const j = journalRow({ uid: 'u1', name: '황은경', date: '2026-12-17', items: [
    { id: 'a', sec: 'work', text: '블로그 발행', cat: 'plan', done: false, note: '사진 보충' },
    { id: 'b', sec: 'lead', leadId: 'L1', leadName: '망원 카페', text: '통화 — 관심 많음', done: true, at: '2026-12-19T15:00', booked: '2026-12-19T15:00' },
    { id: 'c', sec: 'share', text: '샘플 부족' }, { id: 'd', sec: 'next', text: '택배 3건' }, { id: 'e', sec: 'work', text: '  ' },
  ] })
  assert.equal(j.items.length, 4)
  assert.equal(j.issue, '샘플 부족'); assert.equal(j.tomorrow, '택배 3건')
  assert.deepEqual(j.counts, { sales: 1 })
  const rows = journalLines({ ...j, id: 'u1_2026-12-17' })
  assert.equal(rows[0].length, SHEET_HEAD.length)
  assert.deepEqual(rows.map((r) => r[1]), ['① 고객', '② 주요업무', '③ 공유·특이', '④ 내일 예정'])
  assert.deepEqual(rows[0].slice(3, 7), ['망원 카페', '[일정] 통화 — 관심 많음', '완료', '12/19 15:00'])
  assert.deepEqual(rows[1].slice(5, 8), ['진행중', '', '사진 보충'])
  assert.equal(rows[1][9], 'u1_2026-12-17#01#a')
})

test('예전 일지도 4칸으로 · 탭 이름 고정 번호', () => {
  const its = journalItems({ items: [{ text: '통화', leadId: 'L', done: true }, { text: '정산', done: true }], issue: '공유1\n공유2', tomorrow: '내일1' })
  assert.deepEqual(its.map((i) => i.sec), ['lead', 'work', 'share', 'share', 'next'])
  assert.deepEqual(journalTabs(['김현수', '황은경', '이소영', '새직원', '이자원']).map((t) => t.tab), ['1. 이소영 업무일지', '2. 이자원 업무일지', '3. 황은경 업무일지', '4. 김현수 업무일지', '5. 새직원 업무일지'])
  assert.equal(journalTabs(['김현수'])[0].tab, '4. 김현수 업무일지')
})

test('영업부 전달 — 영업부 모두 확인해야 끝, 내 미확인 수', () => {
  const members = [{ id: 's1', name: '김현수', role: 'sales' }, { id: 's2', name: '이자원', role: 'lead' }, { id: 't', name: '황은경', role: 'tm' }]
  assert.equal(salesTeam(members).length, 2)
  const leads = [
    { id: 'L1', name: '망원 카페', handoff: { at: '2026-12-19T15:00', by: 't', createdAt: '2026-12-17T10:00:00Z', acks: { s1: '2026-12-17T11:00:00Z' } } },
    { id: 'L2', name: '합정 필라', handoff: { at: '2026-12-18T11:00', by: 't', createdAt: '2026-12-17T10:00:00Z', acks: { s1: 'x', s2: 'y' } } },
    { id: 'L3', name: '예전', handoff: { at: '2026-11-01T11:00', by: 't', createdAt: '2026-11-01T10:00:00Z', acks: { s1: 'x', s2: 'y' } } },
    { id: 'L4', name: '전달 없음' },
  ]
  const h = handoffs(leads, members, '2026-12-17')
  assert.deepEqual(h.map((x) => x.leadName), ['망원 카페', '합정 필라'])
  assert.equal(h[0].done, false); assert.equal(h[1].done, true)
  assert.equal(pendingFor(h, 's2'), 1); assert.equal(pendingFor(h, 's1'), 0); assert.equal(pendingFor(h, 't'), 0)
})
