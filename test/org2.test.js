// 2026-12 조직 개편: 업무일지 · 개인비서/대표비서 · 부서 총괄 · 기존 자료 불변
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDb } from './fakeDb.js'
import { classify, autoItems, journalRow, journalCsv, journalLines, countByCat } from '../shared/journal.js'
import { dailyFor, weeklyFor, ceoDigest, inbox, tellTargets } from '../shared/secretary.js'
import { salesDigest, opsDigest } from '../shared/divisions.js'

delete process.env.ANTHROPIC_API_KEY
delete process.env.GEMINI_API_KEY

const now = { date: '2026-12-14', at: '2026-12-14T08:30', hm: 510, dow: 1, time: '08:30' }
const members = [
  { id: 'u1', name: '이소영', role: 'admin' },
  { id: 'u2', name: '황은경', role: 'tm' },
  { id: 'u3', name: '이자원', role: 'sales' },
  { id: 'u4', name: '김팀장', role: 'lead' },
]

test('업무일지: 글자로 자동 분류 · 그날 기록으로 미리 채움 · CSV', () => {
  assert.equal(classify('망원 카페 3병 출고'), 'logi')
  assert.equal(classify('상암 필라테스 미팅'), 'sales')
  assert.equal(classify('인스타 릴스 촬영'), 'plan')
  assert.equal(classify('영수증 정리'), 'money')
  assert.equal(classify('예비샵 3일차 체크'), 'trial')
  assert.equal(classify('사무실 정리'), 'etc')
  const items = autoItems('u3', '2026-12-13', {
    activity: [{ by: 'u3', at: '2026-12-13T02:00:00Z', type: 'meet', leadName: '상암 필라테스', text: '시음 이벤트 관심' }, { by: 'u2', at: '2026-12-13T02:00:00Z', type: 'call', leadName: '다른 사람 것' }],
    events: [{ at: '2026-12-13T14:00', title: '주간회의', who: 'all' }, { at: '2026-12-13T15:00', title: '남의 일정', who: 'u2' }],
    jobs: [{ to: 'u3', status: 'done', doneAt: '2026-12-13T09:00:00Z', title: '제안서 보내기' }],
    stockMoves: [{ by: 'u3', date: '2026-12-13', kind: 'out', item: '오륜미네랄', qty: 3, party: '망원 카페' }],
  })
  assert.deepEqual(items.map((i) => i.cat), ['sales', 'meet', 'sales', 'logi'])
  assert.ok(items.every((i) => i.done && i.auto))
  const row = journalRow({ uid: 'u3', name: '이자원', date: '2026-12-13', items: [...items, { text: '  ', cat: 'etc', done: true }, { text: '안 한 일', cat: 'etc', done: false }], issue: '물류팀 6병 준비', tomorrow: '견적서' })
  assert.equal(row.items.length, 5)
  assert.deepEqual(row.counts, { sales: 2, meet: 1, logi: 1 })
  assert.deepEqual(countByCat(row.items), row.counts)
  assert.equal(journalLines(row).length, 7)   // 항목 5 + ③ 공유 1 + ④ 내일 1
  const csv = journalCsv([row])
  assert.ok(csv.startsWith('﻿이름,날짜,구분,분류,고객,내용,상태,일정,참고사항'))
  assert.match(csv, /이자원,2026-12-13,② 주요업무,재고·출고·택배,,출고 오륜미네랄 3 · 망원 카페,완료/)
  assert.match(csv, /이자원,2026-12-13,③ 공유·특이,,,물류팀 6병 준비,공유/)
  assert.match(csv, /이자원,2026-12-13,④ 내일 예정,,,견적서,예정/)
})

test('개인비서: 어제 한 일(일지) · 오늘 일정·할 일·수행할 것 · 알릴 것 → 대표비서가 전달', () => {
  const data = {
    members,
    journals: [{ uid: 'u3', date: '2026-12-13', items: [{ text: '상암 필라테스 미팅', cat: 'sales', done: true }, { text: '안 한 일', cat: 'etc', done: false }], counts: { sales: 1 }, issue: '상암 필라테스 시음 확정 → 재고 6병 준비 필요', tomorrow: '견적서 보내기\n시음 컵 주문' }],
    activity: [{ by: 'u2', at: '2026-12-13T03:00:00Z', type: 'call', leadName: '합정 카페', text: '부재' }],
    jobs: [{ id: 'j1', to: 'u3', by: 'u1', status: 'todo', title: '제안서 초안', due: '2026-12-14' }, { id: 'j2', to: 'u2', by: 'u3', status: 'todo', title: '리스트 20곳', due: '2026-12-14' }],
    leads: [{ id: 'b', name: '상암 필라테스', stage: 'booked', salesId: 'u3', appt: { at: '2026-12-14T15:00' } }],
    events: [{ id: 'e1', at: '2026-12-14T10:00', title: '주간회의', who: 'all' }],
  }
  const r = dailyFor(members[2], data, now)
  assert.equal(r.sections[0].h, '어제 한 일 1건')
  assert.match(r.sections[0].items[0], /\[영업 \(통화·미팅\)\] 상암 필라테스 미팅/)
  assert.ok(r.sections[1].items.some((x) => x.startsWith('10:00 주간회의')))
  assert.ok(r.sections.find((s) => s.h === '오늘 할 일').items.includes('(어제 적은 내일 할 일) 시음 컵 주문'))
  assert.ok(r.sections.find((s) => s.h === '지금 수행할 것'))
  // 재고 이야기 → 대표(물류) · 내가 맡긴 오늘 기한 업무 → 받은 사람
  assert.deepEqual(r.tell.map((t) => t.to).sort(), ['u1', 'u2'])
  // 일지가 없으면 어제 기록으로
  const r2 = dailyFor(members[1], data, now)
  assert.match(r2.sections[0].h, /일지 없음/); assert.match(r2.sections[0].items[0], /합정 카페 통화/)
  // 대표비서
  const all = members.map((m) => dailyFor(m, data, now))
  const c = ceoDigest(all, now)
  assert.equal(c.sections[0].items.length, 4)
  assert.ok(c.sections.find((s) => s.h.startsWith('직원끼리 알릴 것')).items.some((x) => x.startsWith('이자원 → 황은경')))
  assert.ok(c.sections.find((s) => s.h === '어제 업무일지 안 쓴 사람'))
  assert.equal(inbox(all).u2.length, 1)
  // 이름이 나오면 그 사람
  assert.deepEqual(tellTargets('은경님 내일 콜 리스트 부탁', members[0], members).map((m) => m.id), ['u2'])
  const w = weeklyFor(members[2], data, now)
  assert.match(w.sections[0].items[0], /업무일지 1일 작성/)
})

test('영업부총괄 · 물류(재고·정산) 요약', () => {
  const leads = [
    { id: 'a', name: '가', stage: 'nego', salesId: 'u3', updatedAt: '2026-12-01T00:00:00Z' },
    { id: 'b', name: '나', stage: 'booked', salesId: 'u3', updatedAt: '2026-12-13T00:00:00Z' },
    { id: 'c', name: '다', stage: 'won', contract: { date: '2026-12-10' } },
  ]
  const s = salesDigest(leads, now, (id) => ({ u3: '이자원' })[id])
  assert.match(s.sections[0].h, /진행 중 2곳 · 최근 7일 계약 1곳/)
  assert.equal(s.sections[1].items[0], '가 (계약 협의) → 계약 조건 마무리 · 이자원')
  assert.match(s.sections[2].h, /멈춘 고객 1곳/)
  const o = opsDigest([{ kind: 'in', qty: 12, item: '오륜미네랄 1,000ml', paid: true }, { kind: 'out', qty: 5, item: '오륜미네랄 1,000ml', paid: false, amount: 100000, date: '2026-12-12', party: '망원' }], 10)
  assert.equal(o.low, 1)
  assert.match(o.text, /남은 재고[\s\S]*7 ⚠ 안전재고\(10\) 미만[\s\S]*미결제 출고 1건 · 100,000원/)
})

test('개인비서 서버: 보고는 secReports 에만 쓰고 기존 자료는 그대로', async () => {
  globalThis.__ALFS_FAKE_DB = fakeDb({
    members: Object.fromEntries(members.map((m) => [m.id, { name: m.name, role: m.role }])),
    leads: { b: { name: '상암 필라테스', stage: 'booked', salesId: 'u3', appt: { at: '2026-12-14T15:00' }, updatedAt: '2026-12-13T00:00:00Z' } },
    journals: { 'u3_2026-12-13': { uid: 'u3', name: '이자원', date: '2026-12-13', items: [{ text: '미팅', cat: 'sales', done: true }], counts: { sales: 1 }, issue: '재고 6병 준비 필요' } },
    activity: {}, events: {}, jobs: {}, expenses: {}, contents: {}, stock: {},
  })
  const OLD = ['members', 'leads', 'journals']
  const snap = () => JSON.stringify(OLD.map((c) => globalThis.__ALFS_FAKE_DB.all(c)))
  const before = snap()
  const { runSecretaries } = await import('../api/_lib/personal.js')
  const r = await runSecretaries(now, { kind: 'daily', settings: { personal: { u4: { on: false } } } })
  assert.equal(r.reports.length, 3)                           // 김팀장은 꺼 둠
  assert.ok(r.byUid.u1.sections.some((s) => s.h.startsWith('동료가 알려요')))   // 대표가 재고 이야기를 받음
  const saved = globalThis.__ALFS_FAKE_DB.all('secReports').map((x) => x.id).sort()
  assert.deepEqual(saved, ['u1_2026-12-14_ceo', 'u1_2026-12-14_daily', 'u2_2026-12-14_daily', 'u3_2026-12-14_daily'])
  assert.equal(snap(), before)
  delete globalThis.__ALFS_FAKE_DB
})

test('업무일지 시트: 0. 분류별 요약 (사람 × 월 × 8분류)', async () => {
  const { journalSummary, JSUM_HEAD } = await import('../shared/journal.js')
  const rows = journalSummary([
    { uid: 'u3', name: '이자원', date: '2026-12-12', counts: { sales: 2, logi: 1 }, issue: 'x' },
    { uid: 'u3', name: '이자원', date: '2026-12-13', items: [{ text: '인스타 촬영', cat: 'plan', done: true }, { text: '안 함', cat: 'etc', done: false }] },
    { uid: 'u2', name: '황은경', date: '2026-11-30', counts: { sales: 3 } },
  ])
  assert.equal(rows[0].length, JSUM_HEAD.length)
  assert.deepEqual(rows[0], ['이자원', '2026-12', 2, 2, 0, 0, 1, 1, 0, 0, 0, 4, 1])
  assert.deepEqual(rows[1].slice(0, 4), ['황은경', '2026-11', 1, 3])
})
