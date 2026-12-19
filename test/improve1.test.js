// 2026-12 알프스워크 1·2번 정비 — 업무일지 ① 오입력 안전장치 · 미팅 예약 단일화(handoff) · Brain 지운 기록 정리
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDb } from './fakeDb.js'
import { journalLeadWarnings, looksLikeShopName, moveToWork, journalRow, journalItems } from '../shared/journal.js'
import { bookingFields, handoffs } from '../shared/handoff.js'

delete process.env.ANTHROPIC_API_KEY
delete process.env.GEMINI_API_KEY

test('업무일지 ① 고객 오입력 안전장치 — 실제 8건과 정상 메모 비교', () => {
  const leads = [{ id: 'L22', name: '찜질카페', stage: 'booked' }]
  const bad = ['찜질카페 숲', '원적외선 찜질카페', '스포츠마사지찜질카페/토욜만 운영 페업준비', '찜질카페 온기', '찜질카페 온기/군포점 아니다', '찜질카페 채움', '다온찜질카페 /부재', '라온찜질카페']
  for (const text of bad) {
    const w = journalLeadWarnings([{ sec: 'lead', leadId: 'L22', text }], leads)
    assert.equal(w.length, 1, text)
    assert.ok(looksLikeShopName(text), text)
  }
  // 정상 — 매장 얘기가 들어간 통화 메모는 걸리지 않음
  for (const text of ['통화 — 원장님 미네랄 관심 많음', '원장님 오후에 다시 연락 달라고 하심', '부재중 — 문자 남김']) {
    assert.deepEqual(journalLeadWarnings([{ sec: 'lead', leadId: 'L22', text }], leads), [], text)
  }
  // 줄바꿈으로 여러 샵을 한 칸에
  const multi = journalLeadWarnings([{ sec: 'lead', leadId: 'L22', text: '찜질카페 숲\n라온찜질카페' }], leads)
  assert.match(multi[0], /여러 줄/)
  // ② 주요업무는 검사하지 않음
  assert.deepEqual(journalLeadWarnings([{ sec: 'work', text: '찜질카페 숲' }], leads), [])
})

test('① 고객 → ② 주요업무로 옮기면 고객 연결이 끊기고 분류는 영업으로 남음', () => {
  const moved = { id: 'a', sec: 'lead', leadId: 'L22', leadName: '찜질카페', text: '찜질카페 숲', cat: 'sales', done: true, sent: true, ...moveToWork({ done: true }) }
  const row = journalRow({ uid: 'u2', name: '황은경', date: '2026-12-18', items: [moved] })
  assert.equal(row.items[0].sec, 'work')
  assert.equal(row.items[0].leadId, undefined)
  assert.equal(row.items[0].leadName, undefined)
  assert.equal(row.items[0].cat, 'sales')
  assert.equal(row.counts.sales, 1)
  assert.deepEqual(journalItems(row).map((i) => i.sec), ['work'])
})

test('미팅 예약 단일화 — 고객 카드·업무일지 모두 appt + 영업부 전달(handoff)을 같은 모양으로', () => {
  const now = '2026-12-20T01:00:00.000Z'
  const user = { id: 's1' }, me = { name: '김현수', role: 'sales' }
  // 1) 고객 카드 BookSheet — 영업 1·2 선택
  const lead = { id: 'L22', name: '찜질카페', stage: 'called', salesId: null, salesId2: null }
  const a = bookingFields({ l: lead, user, me, at: '2026-12-21T11:00', place: '매장 방문', salesId: 's1', salesId2: 's2', text: '원장님 관심', date: '2026-12-20', now })
  assert.equal(a.patch.appt.at, '2026-12-21T11:00')
  assert.equal(a.patch.stage, 'booked')
  assert.equal(a.patch.apptAck, false)
  assert.deepEqual(a.patch.salesId, 's1'); assert.deepEqual(a.patch.salesId2, 's2')
  assert.equal(a.patch.handoff.at, '2026-12-21T11:00')
  assert.equal(a.patch.handoff.byName, '김현수')
  assert.deepEqual(a.patch.handoff.acks, { s1: now })   // 잡은 사람이 영업이면 자기 확인은 이미 한 것
  assert.equal(a.selfOnly, false)
  // 2) 업무일지 📅 미팅 잡기 — 영업 담당이 이미 정해진 고객이면 그 값 유지
  const lead2 = { id: 'L22', name: '찜질카페', stage: 'booked', salesId: 's1', salesId2: 's2' }
  const b = bookingFields({ l: lead2, user: { id: 'tm1' }, me: { name: '황은경', role: 'tm' }, at: '2026-12-21T11:00', place: '', text: '미팅 잡음', date: '2026-12-18', now })
  assert.equal(b.patch.appt.at, '2026-12-21T11:00')
  assert.equal('salesId' in b.patch, false)   // 담당을 덮어쓰지 않음
  assert.deepEqual(b.patch.handoff.acks, {})
  assert.equal(b.selfOnly, false)
  assert.equal(b.patch.stage, 'booked')
  // 3) 영업 담당이 한 명이고 본인이 잡으면 selfOnly → 알림 생략, 내 확인 체크
  const solo = bookingFields({ l: lead, user: { id: 's1' }, me: { name: '김현수', role: 'sales' }, at: '2026-12-21T11:00', salesId: 's1', text: '', date: '2026-12-20', now })
  assert.equal(solo.selfOnly, true); assert.equal(solo.patch.apptAck, true)
  // 영업부 전달 보드에도 같은 예약이 뜬다
  const members = [{ id: 's1', name: '김현수', role: 'sales' }, { id: 's2', name: '이자원', role: 'lead' }]
  const board = handoffs([{ id: 'L22', name: '찜질카페', stage: 'booked', salesId: 's1', ...a.patch }], members, '2026-12-20')
  assert.equal(board.length, 1); assert.equal(board[0].done, false); assert.equal(board[0].acks.find((x) => x.id === 's2').at, null)
})

test('Brain — 고객 카드에서 지운 기록의 지식 조각은 정리하고 프로필을 다시 학습', async () => {
  const lead = { name: '찜질카페', stage: 'booked', updatedAt: '2026-12-19T00:00:00Z', appt: { at: '2026-12-21T11:00' } }
  globalThis.__ALFS_FAKE_DB = fakeDb({
    leads: { L22: lead },
    'leads/L22/logs': { keep: { type: 'ack', by: 's1', at: '2026-12-19T01:00', text: '내일 11:00 미팅 확인했습니다' } },
    brain: {
      log_L22_keep: { leadId: 'L22', leadName: '찜질카페', kind: 'log', text: '[2026-12-19 · 예약 확인 · 찜질카페] 김현수\n내일 11:00 미팅 확인했습니다', at: '2026-12-19T01:00', by: 's1', h: 'oldhash', terms: [] },
      log_L22_deleted: { leadId: 'L22', leadName: '찜질카페', kind: 'log', text: '[2026-12-18 · 메모 · 찜질카페] 황은경\n업무일지 · 라온찜질카페', at: '2026-12-18T10:00', by: 'u2', h: 'deletedhash', terms: [] },
      job_keepme: { leadId: 'L22', leadName: '찜질카페', kind: 'job', text: '[맡긴 일 결과] 제안서 초안', at: '2026-12-19T02:00', by: 'u1', h: 'jobhash', terms: [] },
    },
    members: { s1: { name: '김현수', role: 'sales' } },
  })
  const { syncBrain } = await import('../api/_lib/brain.js')
  const r = await syncBrain({ leadIds: ['L22'] })
  assert.equal(r.pruned, 1)
  assert.equal(r.learned, 1)
  const ids = globalThis.__ALFS_FAKE_DB.all('brain').map((c) => c.id).sort()
  assert.ok(!ids.includes('log_L22_deleted'))
  assert.ok(ids.includes('log_L22_keep')); assert.ok(ids.includes('job_keepme')); assert.ok(ids.includes('lead_L22'))
  const prof = globalThis.__ALFS_FAKE_DB.all('customerBrain')[0]
  assert.equal(prof.facts, 3)
  delete globalThis.__ALFS_FAKE_DB
})
