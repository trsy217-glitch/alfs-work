// 2026-12 플로우 수정: 업무일지 고객별 · 엑셀 명단 올리기 · 한눈에 보기
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { autoItems, journalRow, journalByCustomer, journalLines, SHEET_HEAD } from '../shared/journal.js'
import { guessColumns, looksLikeHead, parseCsv, toRows, fmtPhone } from '../shared/leadImport.js'
import { overview } from '../shared/dashboard.js'
import { TABS, NAV, SIDE } from '../src/org.js'

test('업무일지 — 고객 연결 · 고객별 모아보기 · 시트 고객 열', () => {
  const items = autoItems('u1', '2026-12-16', { activity: [{ by: 'u1', at: '2026-12-16T01:00:00Z', type: 'call', leadId: 'L1', leadName: '망원 카페', text: '미팅 잡음' }] })
  assert.equal(items[0].leadId, 'L1')
  const j1 = journalRow({ uid: 'u1', name: '김티엠', date: '2026-12-16', items: [...items, { text: '샘플 전달', cat: 'sales', done: true, auto: false, leadId: 'L1', leadName: '망원 카페', sent: true }, { text: '고객 없는 일', cat: 'etc', done: true }] })
  const j2 = journalRow({ uid: 'u2', name: '박영업', date: '2026-12-17', items: [{ text: '견적', cat: 'sales', done: true, leadId: 'L1', leadName: '망원 카페' }, { text: '첫 통화', cat: 'tm', done: true, leadId: 'L2', leadName: '합정 필라테스' }] })
  assert.equal(j1.items[1].sent, true)
  const g = journalByCustomer([j1, j2])
  assert.deepEqual(g.map((x) => x.leadName), ['망원 카페', '합정 필라테스'])
  assert.equal(g[0].items.length, 3)
  assert.equal(SHEET_HEAD[4], '고객')
  assert.equal(journalLines(j2)[0][4], '망원 카페')
})

test('엑셀 명단 — 머리줄 열 맞추기 · 전화번호 · 중복', () => {
  const t = parseCsv('\ufeff상호,원장님,연락처,업종,주소,비고\n"망원 카페, 2호점",김원장,1012345678,카페,마포구,"메모 ""1"""\n합정 필라테스,,010-9999-0000,필라테스,마포,\n중복집,,010 1234 5678,,,\n')
  assert.ok(looksLikeHead(t[0]))
  const c = guessColumns(t[0])
  assert.deepEqual(c, { name: 0, person: 1, phone: 2, category: 3, region: 4, memo: 5 })
  const rows = toRows(t.slice(1), c, [{ phone: '010-9999-0000' }])
  assert.equal(rows[0].name, '망원 카페, 2호점')
  assert.equal(rows[0].phone, '010-1234-5678')
  assert.equal(rows[0].memo, '메모 "1"')
  assert.equal(rows[1].dup, 'app'); assert.equal(rows[1].on, false)
  assert.equal(rows[2].dup, 'file')
  assert.equal(fmtPhone('0212345678'), '02-1234-5678')
})

test('한눈에 보기 — 흐름 · 사람별 · 재고 · 미결제', () => {
  const leads = [{ id: 'a', stage: 'new', createdAt: '2026-12-17T01:00:00Z' }, { id: 'b', stage: 'booked', salesId: 'u2', appt: { at: '2026-12-17T15:00' } }, { id: 'c', stage: 'won', contract: { date: '2026-12-02' } }, { id: 'd', stage: 'lost' }, { id: 'e', stage: 'hold' }]
  const o = overview({ leads, activity: [{ by: 'u1', type: 'call', at: '2026-12-17T02:00:00Z' }], members: [{ id: 'u1', name: 'TM', role: 'tm' }, { id: 'u2', name: '영업', role: 'sales' }], stock: [{ kind: 'in', item: '오륜미네랄', qty: 20, date: '2026-12-01' }, { kind: 'out', item: '오륜미네랄', qty: 15, date: '2026-12-10', amount: 300000, paid: false }], journals: [{ uid: 'u1', date: '2026-12-17' }] }, '2026-12-17')
  assert.deepEqual(o.flow.map((f) => f.n2), [1, 1, 0, 0, 1])
  assert.deepEqual(o.side.map((f) => f.n2), [1, 1])
  assert.equal(o.kpi.calls, 1); assert.equal(o.kpi.meetings, 1); assert.equal(o.kpi.wonMonth, 1); assert.equal(o.kpi.newLeads, 1)
  assert.equal(o.people.find((p) => p.id === 'u2').today, 1)
  assert.equal(o.people.find((p) => p.id === 'u1').journal, 'today')
  assert.equal(o.levels[0].left, 5); assert.equal(o.levels[0].low, true)
  assert.equal(o.money.receive, 300000)
})

test('메뉴 — 예전 주소 그대로 + 한눈에 보기 추가', () => {
  for (const k of ['hq', 'ceo', 'journal', 'sheets', 'scout', 'sales', 'trial', 'partners', 'stock', 'finance', 'schedule', 'meeting', 'partnerhub', 'agents', 'team', 'marketing', 'trends', 'report']) assert.ok(TABS.some((t) => t.k === k), k)
  assert.ok(TABS.some((t) => t.k === 'dash'))
  assert.ok(NAV.some((n) => n.k === 'dash'))
  assert.ok(SIDE[0].items.includes('dash'))
})
