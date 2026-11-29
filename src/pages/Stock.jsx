import { useEffect, useMemo, useState } from 'react'
import { callAgent, stockApi } from '../store.js'
import { STOCK_ITEMS, STOCK_KIND, stockLevels } from '../../shared/stock.js'
import { shiftMonth, todayStr, won } from '../../shared/time.js'
import { Chips, Empty, Group, PersonPick, Sheet, moneyInput, parseMoney } from '../ui.jsx'

/** 재고를 적거나 바꾸면 그 달 장부를 구글 시트에 다시 씀 (기다리지 않음) */
export const syncBook = (month) => { callAgent('bookSheet', { month }).catch(() => {}) }

/* 미네랄 재고 — 입고·출고, 결제 여부, 담당. 입고는 매입(−), 출고는 매출(+)로 정산 장부에 자동으로 잡힙니다 */
export default function Stock({ ctx }) {
  const { user, isAdmin } = ctx
  const [rows, setRows] = useState(null)
  const [month, setMonth] = useState(todayStr().slice(0, 7))
  const [kind, setKind] = useState('all')
  const [adding, setAdding] = useState(null)
  const [viewing, setViewing] = useState(null)
  useEffect(() => stockApi.watch(setRows), [])

  const all = rows || []
  const levels = useMemo(() => stockLevels(all), [all])
  const inMonth = all.filter((r) => r.month === month).sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')))
  const shown = kind === 'all' ? inMonth : kind === 'unpaid' ? inMonth.filter((r) => !r.paid) : inMonth.filter((r) => r.kind === kind)
  const sum = (k) => inMonth.filter((r) => r.kind === k)
  const qty = (l) => l.reduce((n, r) => n + (Number(r.qty) || 0), 0)
  const amt = (l) => l.reduce((n, r) => n + (Number(r.amount) || 0), 0)
  const unpaid = inMonth.filter((r) => !r.paid)
  const [y, m] = month.split('-')

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">미네랄 재고</h1>
        <div className="weeknav" aria-label="월">
          <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="이전 달">‹</button>
          <b className="num">{y}.{m}</b>
          <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="다음 달">›</button>
        </div>
      </div>

      <div className="sum">
        <div className="sum-l">지금 남은 재고</div>
        {levels.length ? levels.map((l) => (
          <div key={l.item} className="stock-level">
            <span>{l.item}</span>
            <b className={`num ${l.left < 0 ? 'neg' : ''}`}>{won(l.left)}<small>개</small></b>
          </div>
        )) : <div className="sum-t num">0<small>개</small></div>}
        <div className="sum-split">
          <div>{Number(m)}월 입고<b className="num">{won(qty(sum('in')))}개 · {won(amt(sum('in')))}원</b></div>
          <div>{Number(m)}월 출고<b className="num">{won(qty(sum('out')))}개 · {won(amt(sum('out')))}원</b></div>
          <div>미결제<b className="num">{unpaid.length}건 · {won(amt(unpaid))}원</b></div>
        </div>
      </div>
      <p className="muted small">입고는 매입(−), 출고는 매출(+)로 정산의 '매출·매입' 장부에 자동으로 들어가고, 구글 시트에도 함께 기록돼요.</p>

      {rows === null ? <p className="muted center pad">불러오는 중…</p> : (
        <>
          {inMonth.length > 0 && <Chips scroll value={kind} onChange={setKind} items={[
            { k: 'all', n: '전체', c: inMonth.length },
            { k: 'in', n: '입고', c: sum('in').length },
            { k: 'out', n: '출고', c: sum('out').length },
            { k: 'unpaid', n: '미결제', c: unpaid.length },
          ]} />}
          <div className="list">
            {!shown.length ? <Empty title="이 달 입고·출고 기록이 없어요">아래 버튼으로 미네랄이 들어오면 '입고', 나가면 '출고'로 적어 주세요.</Empty>
              : shown.map((r) => <Row key={r.id} r={r} who={ctx.nameOf(r.by)} onOpen={() => setViewing(r)} />)}
          </div>
        </>
      )}

      <div className="dock">
        <div className="dock-row">
          <button type="button" className="btn-primary dock-btn" onClick={() => setAdding('in')}>입고 입력</button>
          <button type="button" className="btn-ghost dock-btn" onClick={() => setAdding('out')}>출고 입력</button>
        </div>
      </div>

      {adding && <AddSheet ctx={ctx} kind={adding} levels={levels} onClose={() => setAdding(null)} onSaved={(r) => { setAdding(null); setMonth(r.month); syncBook(r.month) }} />}
      {viewing && <ViewSheet r={viewing} ctx={ctx} canEdit={isAdmin || viewing.createdBy === user.id} onClose={() => setViewing(null)} />}
    </div>
  )
}

function Row({ r, who, onOpen }) {
  return (
    <button type="button" className="xrow" onClick={onOpen}>
      <span className={`xthumb stock-${r.kind}`}>{STOCK_KIND[r.kind]}</span>
      <span className="xmid">
        <span className="xt">{r.item} · {won(r.qty)}개</span>
        <span className="xs">{r.date.slice(5).replace('-', '.')}{r.party && ` · ${r.party}`}{who && ` · ${who}`}</span>
      </span>
      <span className="xr">
        <span className="xamt num">{r.kind === 'out' ? '+' : '−'}{won(r.amount)}원</span>
        <span className={`xpill ${r.paid ? 'st-paid' : 'st-pending'}`}>{r.paid ? '결제 완료' : '미결제'}</span>
      </span>
    </button>
  )
}

function AddSheet({ ctx, kind, levels, onClose, onSaved }) {
  const shops = ctx.data.leads.filter((l) => l.stage === 'won')
  const [date, setDate] = useState(todayStr())
  const [item, setItem] = useState(STOCK_ITEMS[0])
  const [other, setOther] = useState('')
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState('')
  const [amount, setAmount] = useState('')
  const [amtTouched, setAmtTouched] = useState(false)
  const [leadId, setLeadId] = useState('')
  const [party, setParty] = useState(kind === 'in' ? '총공급업자' : '')
  const [paid, setPaid] = useState(false)
  const [by, setBy] = useState(ctx.user.id)
  const [memo, setMemo] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  const name = item === '__other' ? other.trim() : item
  const q = parseMoney(qty)
  const autoAmt = q * parseMoney(price)
  const total = amtTouched ? parseMoney(amount) : autoAmt
  const left = levels.find((l) => l.item === name)?.left ?? 0
  const pickShop = (id) => { setLeadId(id); const s = shops.find((x) => x.id === id); if (s) setParty(s.name) }

  const submit = async () => {
    if (!name) return setErr('품목을 적어 주세요.')
    if (!q) return setErr('수량을 적어 주세요.')
    if (!by) return setErr('담당을 골라 주세요.')
    setBusy(true); setErr('')
    try {
      const r = await stockApi.add(ctx.user, {
        kind, date, month: date.slice(0, 7), item: name.slice(0, 40), qty: q, unitPrice: parseMoney(price), amount: total,
        party: party.trim().slice(0, 40), ...(leadId ? { leadId } : {}), paid, ...(paid ? { paidAt: date } : {}), by, memo: memo.trim().slice(0, 80),
      })
      ctx.say(`${STOCK_KIND[kind]} 저장했어요`)
      onSaved(r)
    } catch { setErr('저장하지 못했어요. 네트워크를 확인하고 다시 눌러 주세요.') } finally { setBusy(false) }
  }

  return (
    <Sheet title={`미네랄 ${STOCK_KIND[kind]}`} onClose={onClose} busy={busy} onSubmit={submit}>
      <div className="row2">
        <label className="field"><span>날짜</span><input type="date" className="inp" value={date} onChange={(e) => setDate(e.target.value || todayStr())} /></label>
        <label className="field"><span>담당</span><PersonPick ctx={ctx} value={by} onChange={setBy} /></label>
      </div>
      <label className="field"><span>품목</span>
        <select className="inp" value={item} onChange={(e) => setItem(e.target.value)}>
          {STOCK_ITEMS.map((i) => <option key={i} value={i}>{i}</option>)}
          {levels.filter((l) => !STOCK_ITEMS.includes(l.item)).map((l) => <option key={l.item} value={l.item}>{l.item}</option>)}
          <option value="__other">다른 미네랄 품목 직접 입력</option>
        </select>
      </label>
      {item === '__other' && <input className="inp" maxLength={40} value={other} onChange={(e) => setOther(e.target.value)} placeholder="예: 오륜미네랄 500ml" />}
      <div className="row2">
        <label className="field"><span>수량 (개)</span><input className="inp num" inputMode="numeric" value={qty} onChange={moneyInput(setQty)} placeholder="0" /></label>
        <label className="field"><span>단가 (원)</span><input className="inp num" inputMode="numeric" value={price} onChange={moneyInput(setPrice)} placeholder="0" /></label>
      </div>
      <label className="field"><span>금액 (원) {!amtTouched && autoAmt > 0 && <small className="muted">수량 × 단가</small>}</span>
        <div className="amount"><input className="num" inputMode="numeric" value={amtTouched ? amount : (autoAmt ? autoAmt.toLocaleString('ko-KR') : '')} onChange={(e) => { setAmtTouched(true); moneyInput(setAmount)(e) }} placeholder="0" /><b>원</b></div>
      </label>
      {kind === 'out' && q > left && <p className="hint">지금 재고({won(left)}개)보다 많이 나가요. 입고를 먼저 적었는지 확인해 주세요.</p>}
      {kind === 'out' && shops.length > 0 && (
        <label className="field"><span>파트너샵에서 고르기</span>
          <select className="inp" value={leadId} onChange={(e) => pickShop(e.target.value)}>
            <option value="">직접 입력</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}{s.region ? ` · ${s.region}` : ''}</option>)}
          </select>
        </label>
      )}
      <label className="field"><span>{kind === 'in' ? '받은 곳 (공급처)' : '보낸 곳 (매장·고객)'}</span>
        <input className="inp" maxLength={40} value={party} onChange={(e) => { setParty(e.target.value); setLeadId('') }} placeholder={kind === 'in' ? '예: 총공급업자' : '예: 망원 ○○필라테스'} />
      </label>
      <div className="field"><span>{kind === 'in' ? '대금 지급' : '대금 받음'}</span>
        <div className="seg">{[[false, '미결제'], [true, '결제 완료']].map(([v, n]) => <button type="button" key={n} aria-pressed={paid === v} onClick={() => setPaid(v)}>{n}</button>)}</div>
      </div>
      <label className="field"><span>메모</span><input className="inp" maxLength={80} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 체험용 2개 포함, 세금계산서 발행" /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function ViewSheet({ r, ctx, canEdit, onClose }) {
  const [sure, setSure] = useState(false)
  const run = async (fn, msg) => { try { await fn(); ctx.say(msg); syncBook(r.month); onClose() } catch { ctx.say('처리하지 못했어요') } }
  return (
    <Sheet title={`${STOCK_KIND[r.kind]} · ${r.item} ${won(r.qty)}개`} onClose={onClose}>
      <dl className="kv">
        <dt>날짜</dt><dd>{r.date.replaceAll('-', '.')}</dd>
        <dt>수량</dt><dd>{won(r.qty)}개{r.unitPrice ? ` × ${won(r.unitPrice)}원` : ''}</dd>
        <dt>금액</dt><dd>{won(r.amount)}원 · 장부에 {r.kind === 'out' ? '매출(+)' : '매입(−)'}</dd>
        <dt>{r.kind === 'in' ? '받은 곳' : '보낸 곳'}</dt><dd>{r.party || '—'}</dd>
        <dt>결제</dt><dd>{r.paid ? `결제 완료${r.paidAt ? ` · ${r.paidAt.replaceAll('-', '.')}` : ''}` : '미결제'}</dd>
        <dt>담당</dt><dd>{ctx.nameOf(r.by) || '—'}</dd>
        <dt>메모</dt><dd>{r.memo || '—'}</dd>
        <dt>적은 사람</dt><dd>{ctx.nameOf(r.createdBy) || '—'}</dd>
      </dl>
      {canEdit && (
        <div className="btn-row">
          {r.paid
            ? <button type="button" className="btn-ghost" onClick={() => run(() => stockApi.update(r, { paid: false, paidAt: '' }), '미결제로 바꿨어요')}>미결제로 되돌리기</button>
            : <button type="button" className="btn-primary" onClick={() => run(() => stockApi.update(r, { paid: true, paidAt: todayStr() }), '결제 완료로 바꿨어요')}>결제 완료로 바꾸기</button>}
        </div>
      )}
      {ctx.isAdmin && <button type="button" className="link danger" onClick={() => (sure ? run(() => stockApi.remove(r), '삭제했어요') : setSure(true))}>{sure ? '한 번 더 누르면 삭제돼요' : '이 기록 삭제'}</button>}
    </Sheet>
  )
}
