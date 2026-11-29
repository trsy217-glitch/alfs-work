// 미네랄 재고 + 매출·매입 장부 — 앱 화면과 서버(구글 시트 보내기)가 같은 계산을 씁니다.
//
// stock/{id}   미네랄 입고·출고 { kind:'in'|'out', date, month, item, qty, unitPrice, amount, party, leadId?, paid, paidAt?, by, memo, createdBy, createdAt }
//              입고 = 매입(−), 출고 = 매출(+) 으로 장부에 자동으로 잡힙니다.
// ledger/{id}  미네랄이 아닌 매출·매입 { kind:'sale'|'purchase', date, month, item, amount, party, paid, paidAt?, by, memo, createdBy, createdAt }
//              미네랄은 여기 적지 않고 재고에서 입력합니다 (두 번 잡히지 않게).

export const STOCK_ITEMS = ['오륜미네랄 1,000ml']
export const STOCK_KIND = { in: '입고', out: '출고' }
export const LEDGER_KIND = { sale: '매출', purchase: '매입' }

/** 미네랄 품목인지 — 매출·매입 직접 입력에서는 막습니다 */
export const isMineral = (text) => /미네랄|mineral|오륜/i.test(String(text || ''))

const num = (v) => Number(v) || 0

/** 품목별 현재 재고 { item: { in, out, left } } (날짜 상관없이 전체) */
export function stockLevels(entries = []) {
  const by = {}
  for (const e of entries) {
    const k = e.item || STOCK_ITEMS[0]
    const o = (by[k] ||= { item: k, in: 0, out: 0, left: 0 })
    if (e.kind === 'in') o.in += num(e.qty)
    else if (e.kind === 'out') o.out += num(e.qty)
    o.left = o.in - o.out
  }
  return Object.values(by)
}

/** 장부 한 줄로 — 재고(입고=매입, 출고=매출)와 직접 입력(미네랄 아닌 것)을 합침 */
export function bookRows(stock = [], ledger = [], month) {
  const inM = (r) => !month || r.month === month
  const fromStock = stock.filter(inM).map((e) => ({
    id: e.id, source: 'stock', date: e.date, month: e.month,
    kind: e.kind === 'in' ? 'purchase' : 'sale',
    item: e.item || STOCK_ITEMS[0], qty: num(e.qty), unitPrice: num(e.unitPrice), amount: num(e.amount),
    party: e.party || '', paid: !!e.paid, by: e.by || '', memo: e.memo || '',
  }))
  const manual = ledger.filter(inM).map((e) => ({
    id: e.id, source: 'manual', date: e.date, month: e.month, kind: e.kind,
    item: e.item || '', qty: '', unitPrice: '', amount: num(e.amount),
    party: e.party || '', paid: !!e.paid, by: e.by || '', memo: e.memo || '',
  }))
  return [...fromStock, ...manual].sort((a, b) => (b.date || '').localeCompare(a.date || ''))
}

/** 한 달 합계 */
export function bookTotals(rows = [], expenseTotal = 0) {
  const t = { sales: 0, purchases: 0, gross: 0, unpaidSales: 0, unpaidPurchases: 0, mineralSales: 0, mineralPurchases: 0, expenses: num(expenseTotal), net: 0 }
  for (const r of rows) {
    if (r.kind === 'sale') { t.sales += r.amount; if (!r.paid) t.unpaidSales += r.amount; if (r.source === 'stock') t.mineralSales += r.amount }
    else { t.purchases += r.amount; if (!r.paid) t.unpaidPurchases += r.amount; if (r.source === 'stock') t.mineralPurchases += r.amount }
  }
  t.gross = t.sales - t.purchases
  t.net = t.gross - t.expenses
  return t
}

/** 구글 시트로 보낼 한 달 묶음 */
export function bookSheetData({ stock = [], ledger = [], members = [], expenses = [] }, month) {
  const nameOf = (id) => members.find((m) => m.id === id)?.name || ''
  const expenseTotal = expenses.filter((e) => e.month === month && e.status !== 'rejected').reduce((s, e) => s + num(e.amount), 0)
  const rows = bookRows(stock, ledger, month)
  const totals = bookTotals(rows, expenseTotal)
  // 그 달 말 기준 재고 (그 달까지의 입출고)
  const levels = stockLevels(stock.filter((e) => (e.month || '') <= month))
  const stockRows = stock.filter((e) => e.month === month).sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((e) => ({
    date: e.date, kind: STOCK_KIND[e.kind] || e.kind, item: e.item || STOCK_ITEMS[0], qty: num(e.qty), unitPrice: num(e.unitPrice), amount: num(e.amount),
    party: e.party || '', paid: e.paid ? '결제 완료' : '미결제', person: nameOf(e.by), memo: e.memo || '',
  }))
  const book = [...rows].reverse().map((r) => ({
    date: r.date, kind: LEDGER_KIND[r.kind], sign: r.kind === 'sale' ? r.amount : -r.amount,
    item: r.item, qty: r.qty, party: r.party, paid: r.paid ? '결제 완료' : '미결제',
    from: r.source === 'stock' ? '미네랄 재고' : '직접 입력', person: nameOf(r.by), memo: r.memo,
  }))
  return { month, totals, levels, stockRows, book }
}
