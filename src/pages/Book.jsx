import { useEffect, useState } from 'react'
import { callAgent, ledgerApi, stockApi } from '../store.js'
import { LEDGER_KIND, bookRows, bookTotals, isMineral } from '../../shared/stock.js'
import { shiftMonth, todayStr, won } from '../../shared/time.js'
import { Chips, Empty, Group, PersonPick, Sheet, moneyInput, parseMoney } from '../ui.jsx'

/* 매출·매입 장부 (대표) — 미네랄은 재고 입고(매입 −)·출고(매출 +)에서 자동으로, 미네랄이 아닌 것만 여기서 직접 적습니다 */
export default function Book({ ctx }) {
  const [stock, setStock] = useState(null)
  const [ledger, setLedger] = useState(null)
  const [month, setMonth] = useState(todayStr().slice(0, 7))
  const [kind, setKind] = useState('all')
  const [adding, setAdding] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [sending, setSending] = useState(false)
  const [msg, setMsg] = useState(null)
  useEffect(() => stockApi.watch(setStock), [])
  useEffect(() => ledgerApi.watch(setLedger), [])

  const rows = bookRows(stock || [], ledger || [], month)
  const expTotal = ctx.data.expenses.filter((e) => e.month === month && e.status !== 'rejected').reduce((n, e) => n + (Number(e.amount) || 0), 0)
  const t = bookTotals(rows, expTotal)
  const shown = kind === 'all' ? rows : kind === 'unpaid' ? rows.filter((r) => !r.paid) : rows.filter((r) => r.kind === kind)
  const [y, m] = month.split('-')

  const send = async () => {
    setSending(true); setMsg(null)
    const r = await callAgent('bookSheet', { month })
    setSending(false)
    setMsg(r.ok ? { ok: true, t: `구글 시트에 보냈어요 · ${y}.${m} · ${r.rows}줄` } : { ok: false, t: r.reason || r.error || '보내지 못했어요.' })
  }

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">매출·매입</h1>
        <div className="weeknav" aria-label="월">
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="이전 달">‹</button>
          <b className="num">{y}.{m}</b>
          <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="다음 달">›</button>
        </div>
      </div>

      <div className="sum">
        <div className="sum-l">{Number(m)}월 차익 (매출 − 매입)</div>
        <div className={`sum-t num ${t.gross < 0 ? 'neg' : ''}`}>{t.gross < 0 ? '−' : ''}{won(Math.abs(t.gross))}<small>원</small></div>
        <div className="sum-split sum-split-4">
          <div>매출 (+)<b className="num">{won(t.sales)}</b></div>
          <div>매입 (−)<b className="num">{won(t.purchases)}</b></div>
          <div>미수금<b className="num">{won(t.unpaidSales)}</b></div>
          <div>미지급<b className="num">{won(t.unpaidPurchases)}</b></div>
        </div>
      </div>
      <p className="muted small">비용·영수증 {won(t.expenses)}원을 빼면 이 달 남는 돈은 <b className="num">{t.net < 0 ? '−' : ''}{won(Math.abs(t.net))}원</b>이에요 (참고용). 미네랄 매출 {won(t.mineralSales)}원 · 매입 {won(t.mineralPurchases)}원은 재고에서 자동으로 들어온 금액이에요.</p>

      <Group title="구글 시트" note="재고를 적을 때마다, 그리고 매일 밤 자동으로 그 달 장부가 시트에 다시 써져요. 지금 바로 맞추고 싶을 때 누르세요.">
        <button type="button" className="btn-ghost" onClick={send} disabled={sending}>{sending ? '보내는 중…' : '이 달 장부를 구글 시트로 보내기'}</button>
        {msg && <p className={msg.ok ? 'report-ok' : 'err'} role="status">{msg.t}</p>}
      </Group>

      {stock === null || ledger === null ? <p className="muted center pad">불러오는 중…</p> : (
        <>
          {rows.length > 0 && <Chips scroll value={kind} onChange={setKind} items={[
            { k: 'all', n: '전체', c: rows.length },
            { k: 'sale', n: '매출', c: rows.filter((r) => r.kind === 'sale').length },
            { k: 'purchase', n: '매입', c: rows.filter((r) => r.kind === 'purchase').length },
            { k: 'unpaid', n: '미결제', c: rows.filter((r) => !r.paid).length },
          ]} />}
          <div className="list">
            {!shown.length ? <Empty title="이 달 매출·매입이 없어요">미네랄은 '미네랄 재고' 탭에서 입고·출고를 적으면 여기에 자동으로 들어와요. 미네랄이 아닌 매출·매입만 아래 버튼으로 적어 주세요.</Empty>
              : shown.map((r) => (
                <button type="button" key={`${r.source}-${r.id}`} className="xrow" onClick={() => setViewing(r)}>
                  <span className={`xthumb book-${r.kind}`}>{LEDGER_KIND[r.kind]}</span>
                  <span className="xmid">
                    <span className="xt">{r.item}{r.qty ? ` · ${won(r.qty)}개` : ''}{r.source === 'stock' && <span className="via">미네랄 재고</span>}</span>
                    <span className="xs">{r.date.slice(5).replace('-', '.')}{r.party && ` · ${r.party}`}{r.by && ` · ${ctx.nameOf(r.by)}`}</span>
                  </span>
                  <span className="xr">
                    <span className={`xamt num ${r.kind === 'sale' ? 'pos' : 'neg'}`}>{r.kind === 'sale' ? '+' : '−'}{won(r.amount)}원</span>
                    <span className={`xpill ${r.paid ? 'st-paid' : 'st-pending'}`}>{r.paid ? '결제 완료' : '미결제'}</span>
                  </span>
                </button>
              ))}
          </div>
        </>
      )}

      <div className="dock">
        <button type="button" className="btn-primary dock-btn" onClick={() => setAdding(true)}>미네랄이 아닌 매출·매입 입력</button>
      </div>

      {adding && <AddSheet ctx={ctx} onClose={() => setAdding(false)} onSaved={(r) => { setAdding(false); setMonth(r.month); callAgent('bookSheet', { month: r.month }).catch(() => {}) }} />}
      {viewing && <ViewSheet r={viewing} ctx={ctx} onClose={() => setViewing(null)} />}
    </div>
  )
}

function AddSheet({ ctx, onClose, onSaved }) {
  const [kind, setKind] = useState('sale')
  const [date, setDate] = useState(todayStr())
  const [item, setItem] = useState('')
  const [amt, setAmt] = useState('')
  const [party, setParty] = useState('')
  const [paid, setPaid] = useState(false)
  const [by, setBy] = useState(ctx.user.id)
  const [memo, setMemo] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const mineral = isMineral(item)
  const submit = async () => {
    if (!item.trim()) return setErr('품목·내용을 적어 주세요.')
    if (mineral) return setErr("미네랄은 '미네랄 재고' 탭에서 입고·출고로 적어 주세요. 여기 적으면 장부에 두 번 잡혀요.")
    const amount = parseMoney(amt)
    if (!amount) return setErr('금액을 적어 주세요.')
    setBusy(true); setErr('')
    try {
      const r = await ledgerApi.add(ctx.user, { kind, date, month: date.slice(0, 7), item: item.trim().slice(0, 40), amount, party: party.trim().slice(0, 40), paid, ...(paid ? { paidAt: date } : {}), by, memo: memo.trim().slice(0, 80) })
      ctx.say(`${LEDGER_KIND[kind]} 저장했어요`)
      onSaved(r)
    } catch { setErr('저장하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.') } finally { setBusy(false) }
  }
  return (
    <Sheet title="매출·매입 입력 (미네랄 제외)" onClose={onClose} busy={busy} onSubmit={submit}>
      <div className="field"><span>구분</span>
        <div className="seg">{[['sale', '매출 (+)'], ['purchase', '매입 (−)']].map(([v, n]) => <button type="button" key={v} aria-pressed={kind === v} onClick={() => setKind(v)}>{n}</button>)}</div>
      </div>
      <div className="row2">
        <label className="field"><span>날짜</span><input type="date" className="inp" value={date} onChange={(e) => setDate(e.target.value || todayStr())} /></label>
        <label className="field"><span>담당</span><PersonPick ctx={ctx} value={by} onChange={setBy} /></label>
      </div>
      <label className="field"><span>품목·내용</span><input className="inp" maxLength={40} value={item} onChange={(e) => setItem(e.target.value)} placeholder={kind === 'sale' ? '예: 효소 10박스, AI 마케팅 컨설팅' : '예: 효소 매입, 체험 키트 제작'} /></label>
      {mineral && <p className="err">미네랄은 '미네랄 재고' 탭에서 입고(매입)·출고(매출)로 적어 주세요. 그러면 여기 장부에 자동으로 들어와요.</p>}
      <label className="field"><span>금액</span>
        <div className="amount"><input className="num" inputMode="numeric" value={amt} onChange={moneyInput(setAmt)} placeholder="0" /><b>원</b></div>
      </label>
      <label className="field"><span>{kind === 'sale' ? '받을 곳 (고객·매장)' : '낼 곳 (거래처)'}</span><input className="inp" maxLength={40} value={party} onChange={(e) => setParty(e.target.value)} /></label>
      <div className="field"><span>{kind === 'sale' ? '대금 받음' : '대금 지급'}</span>
        <div className="seg">{[[false, '미결제'], [true, '결제 완료']].map(([v, n]) => <button type="button" key={n} aria-pressed={paid === v} onClick={() => setPaid(v)}>{n}</button>)}</div>
      </div>
      <label className="field"><span>메모</span><input className="inp" maxLength={80} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 세금계산서 발행" /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function ViewSheet({ r, ctx, onClose }) {
  const [sure, setSure] = useState(false)
  const fromStock = r.source === 'stock'
  const api = fromStock ? stockApi : ledgerApi
  const run = async (fn, msg) => { try { await fn(); ctx.say(msg); callAgent('bookSheet', { month: r.month }).catch(() => {}); onClose() } catch { ctx.say('처리하지 못했어요') } }
  return (
    <Sheet title={`${LEDGER_KIND[r.kind]} ${won(r.amount)}원`} onClose={onClose}>
      <dl className="kv">
        <dt>날짜</dt><dd>{r.date.replaceAll('-', '.')}</dd>
        <dt>품목</dt><dd>{r.item}{r.qty ? ` · ${won(r.qty)}개` : ''}</dd>
        <dt>거래처</dt><dd>{r.party || '—'}</dd>
        <dt>결제</dt><dd>{r.paid ? '결제 완료' : '미결제'}</dd>
        <dt>담당</dt><dd>{ctx.nameOf(r.by) || '—'}</dd>
        <dt>메모</dt><dd>{r.memo || '—'}</dd>
        <dt>어디서</dt><dd>{fromStock ? `미네랄 재고 ${r.kind === 'sale' ? '출고' : '입고'}에서 자동` : '직접 입력'}</dd>
      </dl>
      <div className="btn-row">
        {r.paid
          ? <button type="button" className="btn-ghost" onClick={() => run(() => api.update(r, { paid: false, paidAt: '' }), '미결제로 바꿨어요')}>미결제로 되돌리기</button>
          : <button type="button" className="btn-primary" onClick={() => run(() => api.update(r, { paid: true, paidAt: todayStr() }), '결제 완료로 바꿨어요')}>결제 완료로 바꾸기</button>}
      </div>
      {fromStock
        ? <p className="muted small">수량·금액을 고치거나 지우려면 '미네랄 재고' 탭에서 해 주세요.</p>
        : <button type="button" className="link danger" onClick={() => (sure ? run(() => ledgerApi.remove(r), '삭제했어요') : setSure(true))}>{sure ? '한 번 더 누르면 삭제돼요' : '이 건 삭제'}</button>}
    </Sheet>
  )
}
