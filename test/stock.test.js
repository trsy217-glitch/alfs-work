// 미네랄 재고 · 매출·매입 장부 · 구글 시트 보내기
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDb } from './fakeDb.js'
import { stockLevels, bookRows, bookTotals, bookSheetData, isMineral } from '../shared/stock.js'

const stock = [
  { id: 's1', kind: 'in', date: '2026-11-03', month: '2026-11', item: '오륜미네랄 1,000ml', qty: 300, unitPrice: 55000, amount: 16500000, party: '총공급업자', paid: true, by: 'boss' },
  { id: 's2', kind: 'out', date: '2026-11-10', month: '2026-11', item: '오륜미네랄 1,000ml', qty: 20, unitPrice: 65000, amount: 1300000, party: '망원 필라테스', paid: false, by: 'sa' },
  { id: 's3', kind: 'out', date: '2026-10-28', month: '2026-10', item: '오륜미네랄 1,000ml', qty: 5, amount: 325000, paid: true, by: 'sa' },
]
const ledger = [
  { id: 'l1', kind: 'sale', date: '2026-11-12', month: '2026-11', item: 'AI 마케팅 컨설팅', amount: 500000, paid: true, by: 'boss' },
  { id: 'l2', kind: 'purchase', date: '2026-11-15', month: '2026-11', item: '효소 체험 키트', amount: 200000, paid: false, by: 'boss' },
]
const members = [{ id: 'boss', name: '이소영', role: 'admin' }, { id: 'sa', name: '이자원', role: 'sales' }]
const expenses = [{ month: '2026-11', amount: 80000, status: 'approved' }, { month: '2026-11', amount: 9999, status: 'rejected' }]

test('미네랄 판별 — 직접 입력에서 막을 품목', () => {
  assert.equal(isMineral('오륜미네랄 10병'), true)
  assert.equal(isMineral('Mineral water'), true)
  assert.equal(isMineral('효소 10박스'), false)
})

test('재고 = 입고 합계 − 출고 합계 (전체 기간)', () => {
  assert.deepEqual(stockLevels(stock), [{ item: '오륜미네랄 1,000ml', in: 300, out: 25, left: 275 }])
})

test('장부: 입고=매입, 출고=매출 자동 + 직접 입력 / 월 합계', () => {
  const rows = bookRows(stock, ledger, '2026-11')
  assert.equal(rows.length, 4)
  assert.equal(rows.find((r) => r.id === 's1').kind, 'purchase')
  assert.equal(rows.find((r) => r.id === 's2').kind, 'sale')
  const t = bookTotals(rows, 80000)
  assert.equal(t.sales, 1800000)
  assert.equal(t.purchases, 16700000)
  assert.equal(t.gross, -14900000)
  assert.equal(t.unpaidSales, 1300000)
  assert.equal(t.unpaidPurchases, 200000)
  assert.equal(t.mineralSales, 1300000)
  assert.equal(t.net, -14980000)
})

test('시트 묶음: 부호·담당 이름·그 달 말 재고', () => {
  const d = bookSheetData({ stock, ledger, members, expenses }, '2026-11')
  assert.equal(d.totals.expenses, 80000)
  assert.equal(d.book.length, 4)
  assert.equal(d.book[0].date, '2026-11-03')
  assert.equal(d.book[0].sign, -16500000)
  assert.equal(d.book[0].from, '미네랄 재고')
  assert.equal(d.stockRows[1].person, '이자원')
  assert.equal(d.stockRows[1].paid, '미결제')
  assert.equal(d.levels[0].left, 275)
  // 10월 기준이면 10월까지만
  assert.equal(bookSheetData({ stock, ledger, members, expenses }, '2026-10').levels[0].left, -5)
})

test('앱 → 구글 시트(bookSheet): 서버가 직접 읽어 보냄, 팀원도 호출 가능', async () => {
  process.env.BOOK_SHEET_URL = 'https://script.google.com/macros/s/B/exec'
  process.env.BOOK_SHEET_SECRET = 'B'
  const posted = []
  globalThis.fetch = async (url, opt = {}) => { posted.push(JSON.parse(opt.body)); return { ok: true, status: 200, text: async () => 'ok', json: async () => ({}) } }
  const store = {
    members: Object.fromEntries(members.map((m) => [m.id, m])),
    stock: Object.fromEntries(stock.map((s) => [s.id, s])),
    ledger: Object.fromEntries(ledger.map((l) => [l.id, l])),
    expenses: { e1: expenses[0] },
  }
  globalThis.__ALFS_FAKE_DB = fakeDb(store)
  globalThis.__ALFS_FAKE_AUTH = async (t) => ({ uid: t })
  const { default: app } = await import('../api/app.js')
  const call = async (uid, body) => { let code = 200, out; const res = { status(c) { code = c; return this }, json(j) { out = j; return this }, setHeader() {} }; await app({ method: 'POST', headers: { authorization: `Bearer ${uid}` }, body }, res); return { code, out } }

  const r = await call('sa', { action: 'bookSheet', month: '2026-11' })
  assert.equal(r.out.ok, true)
  assert.equal(r.out.rows, 4)
  const p = posted.at(-1)
  assert.equal(p.secret, 'B'); assert.equal(p.month, '2026-11'); assert.equal(p.by, '이자원')
  assert.equal(p.totals.sales, 1800000)

  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => 'no' })
  assert.deepEqual((await call('sa', { action: 'bookSheet', month: '2026-11' })).out, { ok: false })
  assert.match((await call('boss', { action: 'bookSheet', month: '2026-11' })).out.reason, /SECRET/)
})
