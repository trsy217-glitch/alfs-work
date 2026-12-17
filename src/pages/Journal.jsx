import { useEffect, useMemo, useState } from 'react'
import { JCATS, JCAT, autoItems, classify, journalCsv, journalRow, journalByCustomer } from '../../shared/journal.js'
import { addDays, kst, todayStr } from '../../shared/time.js'
import { act, callAgent, journalApi, jobsApi, stockApi } from '../store.js'
import { Sheet, Empty } from '../ui.jsx'

const dayName = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${'일월화수목금토'[new Date(`${d}T00:00:00Z`).getUTCDay()]})`

/** 업무일지 쓰기 — 접속하면 뜨는 팝업 · 모아보기에서도 엶 */
export function JournalSheet({ ctx, date: date0, journals = [], onClose, onLater }) {
  const today = todayStr()
  const [date, setDate] = useState(date0 || today)
  const prev = journals.find((j) => j.uid === ctx.user.id && j.date === date)
  const [jobs, setJobs] = useState([])
  const [stock, setStock] = useState([])
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => stockApi.watch(setStock), [])
  const auto = useMemo(() => autoItems(ctx.user.id, date, { activity: ctx.data.activity, events: ctx.data.events, jobs, stockMoves: stock }), [ctx.user.id, date, ctx.data.activity, ctx.data.events, jobs, stock])
  const [items, setItems] = useState(null)
  const [issue, setIssue] = useState('')
  const [tomorrow, setTomorrow] = useState('')
  const [add, setAdd] = useState('')
  const [busy, setBusy] = useState(false)
  // 날짜가 바뀌면: 저장된 일지가 있으면 그것, 없으면 그날 기록으로 자동 채움
  useEffect(() => {
    if (prev) { setItems(prev.items || []); setIssue(prev.issue || ''); setTomorrow(prev.tomorrow || '') } else { setItems(null); setIssue(''); setTomorrow('') }
  }, [date, prev?.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = items ?? auto
  const setList = (f) => setItems((cur) => f(cur ?? auto))
  const leadByName = useMemo(() => Object.fromEntries(ctx.data.leads.map((l) => [l.name, l])), [ctx.data.leads])
  const counts = useMemo(() => { const c = {}; list.forEach((i) => { if (i.done && i.text.trim()) c[i.cat] = (c[i.cat] || 0) + 1 }); return c }, [list])

  const addItem = (e) => {
    e?.preventDefault()
    const t = add.trim(); if (!t) return
    const hit = ctx.data.leads.find((l) => l.name.length > 1 && t.includes(l.name)); setList((l) => [...l, { text: t, cat: classify(t), done: true, auto: false, ...(hit ? { leadId: hit.id, leadName: hit.name } : {}) }]); setAdd('')
  }
  const save = async () => {
    if (!list.some((i) => i.text.trim()) && !issue.trim() && !tomorrow.trim()) return ctx.say('한 일을 하나 이상 적어 주세요')
    setBusy(true)
    try {
      // 직접 쓴 항목 중 고객이 연결된 것은 그 고객 카드(영업부)에 기록으로 보냄 — 한 번만(sent)
      const out = []
      for (const it of list) {
        const l = it.leadId && !it.auto && !it.sent && it.done && it.text.trim() ? ctx.data.leads.find((x) => x.id === it.leadId) : null
        if (l) { await act(ctx.user, l, { type: 'note', text: `업무일지 · ${it.text.trim()}` }); out.push({ ...it, sent: true }) } else out.push(it)
      }
      const sentN = out.filter((x, i) => x.sent && !list[i].sent).length
      const row = journalRow({ uid: ctx.user.id, name: ctx.me.name, date, items: out, issue, tomorrow })
      const id = await journalApi.save(ctx.user, row)
      callAgent('journalSheet', { ids: [id] })   // 내 업무 시트(구글 시트 '업무일지_이름' 탭)로 — 설정 안 됐으면 조용히 넘어감
      ctx.say(`${dayName(date)} 업무일지를 저장했어요${sentN ? ` · 고객 카드 ${sentN}곳에 기록` : ''}`)
      onClose()
    } catch { ctx.say('저장하지 못했어요. 네트워크와 Firestore 규칙 게시를 확인해 주세요') } finally { setBusy(false) }
  }

  return (
    <Sheet title={`📝 업무일지 · ${ctx.me.name}`} onClose={onLater || onClose} busy={busy} onSubmit={save} submitLabel="저장">
      <div className="seg seg-sm">
        {[addDays(today, -1), today].map((d) => <button type="button" key={d} aria-pressed={date === d} onClick={() => setDate(d)}>{d === today ? '오늘' : '어제'} {dayName(d)}</button>)}
      </div>
      <p className="hint">{prev ? '저장된 일지를 고치는 중이에요.' : '오늘 남긴 통화·미팅·일정·업무로 미리 채워 두었어요. 체크한 항목만 한 일로 저장되고, 분류는 글자를 보고 자동으로 정해져요. 고객 칸을 채운 항목은 그 고객 카드(영업부)에도 기록돼요.'}</p>

      <ul className="jr-items">
        {list.map((it, i) => (
          <li key={i} className={it.done ? '' : 'off'}>
            <input type="checkbox" checked={it.done} onChange={(e) => setList((l) => l.map((x, k) => (k === i ? { ...x, done: e.target.checked } : x)))} aria-label="한 일로 체크" />
            <input className="inp jr-t" value={it.text} maxLength={200} onChange={(e) => setList((l) => l.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))} />
            <select className="inp jr-c" value={it.cat} onChange={(e) => setList((l) => l.map((x, k) => (k === i ? { ...x, cat: e.target.value } : x)))} aria-label="분류">
              {JCATS.map((c) => <option key={c.k} value={c.k}>{c.n}</option>)}
            </select>
            <input className="inp jr-l" list="jr-leads" value={it.leadName || ''} disabled={it.sent} title={it.sent ? '고객 카드에 보냈어요' : '고객 (선택)'} placeholder="고객" aria-label="고객"
              onChange={(e) => { const v = e.target.value; const l = leadByName[v.trim()]; setList((ls) => ls.map((x, k) => (k === i ? { ...x, leadName: v, leadId: l?.id || null } : x))) }} />
            <button type="button" className="x" aria-label="지우기" onClick={() => setList((l) => l.filter((_, k) => k !== i))}>×</button>
          </li>
        ))}
      </ul>
      <datalist id="jr-leads">{ctx.data.leads.map((l) => <option key={l.id} value={l.name} />)}</datalist>
      <div className="jr-add">
        <input className="inp" value={add} maxLength={200} onChange={(e) => setAdd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) addItem(e) }} placeholder="+ 한 일 추가 (Enter) — 예: 망원 카페 재고 3병 출고" />
        <button type="button" className="btn-ghost sm" onClick={addItem}>추가</button>
      </div>
      {Object.keys(counts).length > 0 && <p className="jr-sum">{JCATS.filter((c) => counts[c.k]).map((c) => <span key={c.k} className={`jr-cat c-${c.k}`}>{c.n} {counts[c.k]}</span>)}</p>}

      <label className="field"><span>공유할 것 · 이슈 (다른 사람에게 알릴 일)</span><textarea className="inp memo" rows={2} maxLength={1000} value={issue} onChange={(e) => setIssue(e.target.value)} placeholder="예: 상암 필라테스 시음 날짜 확정 → 물류팀 6병 준비 필요" /></label>
      <label className="field"><span>내일 할 일</span><textarea className="inp memo" rows={2} maxLength={1000} value={tomorrow} onChange={(e) => setTomorrow(e.target.value)} placeholder="개인비서가 내일 아침 브리핑에 넣어 드려요" /></label>
      {onLater && <button type="button" className="link small" onClick={onLater}>나중에 쓰기</button>}
    </Sheet>
  )
}

/** 업무일지 모아보기 — 분류별 정리 · CSV · 구글 시트 */
export default function Journal({ ctx }) {
  const [rows, setRows] = useState([])
  const [who, setWho] = useState(ctx.isAdmin ? 'all' : ctx.user.id)
  const [month, setMonth] = useState(todayStr().slice(0, 7))
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  const [by, setBy] = useState('date')
  useEffect(() => journalApi.watch(ctx.isAdmin ? null : ctx.user.id, setRows), [ctx.isAdmin, ctx.user.id])
  const shown = rows.filter((j) => (who === 'all' || j.uid === who) && (month === 'all' || j.date.startsWith(month)))
  const total = useMemo(() => { const c = {}; shown.forEach((j) => Object.entries(j.counts || {}).forEach(([k, n]) => { c[k] = (c[k] || 0) + n })); return c }, [shown])
  const max = Math.max(1, ...Object.values(total))
  const mShift = (n) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`) }
  const csv = () => {
    const blob = new Blob([journalCsv(shown)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob)
    a.download = `업무일지_${who === 'all' ? '전체' : ctx.nameOf(who)}_${month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }
  const toSheet = async () => {
    setBusy(true)
    const r = await callAgent('journalSheet', month === 'all' ? { uid: who === 'all' ? null : who } : { uid: who === 'all' ? null : who, from: `${month}-01`, to: `${month}-31` })
    setBusy(false)
    ctx.say(r.offline ? r.reason : r.ok ? `구글 시트로 보냈어요 · ${r.rows}줄${r.people ? ` · ${r.people}명 탭` : ''}` : r.reason || r.error || '보내지 못했어요')
  }
  const mine = rows.find((j) => j.uid === ctx.user.id && j.date === todayStr())

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">업무일지</h1>
        <button type="button" className="btn-primary" onClick={() => setEdit(todayStr())}>{mine ? '오늘 일지 고치기' : '오늘 일지 쓰기'}</button>
      </div>
      <div className="jr-bar">
        {ctx.isAdmin && (
          <select className="inp" value={who} onChange={(e) => setWho(e.target.value)} aria-label="사람">
            <option value="all">전체 직원</option>
            {ctx.people.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        <span className="seg seg-sm">
          <button type="button" onClick={() => mShift(-1)} disabled={month === 'all'}>‹</button>
          <button type="button" aria-pressed={month !== 'all'} onClick={() => setMonth(todayStr().slice(0, 7))}>{month === 'all' ? '이번 달' : `${month.slice(0, 4)}.${month.slice(5)}`}</button>
          <button type="button" onClick={() => mShift(1)} disabled={month === 'all'}>›</button>
          <button type="button" aria-pressed={month === 'all'} onClick={() => setMonth('all')}>전체</button>
        </span>
        <span className="seg seg-sm"><button type="button" aria-pressed={by === 'date'} onClick={() => setBy('date')}>날짜·분류별</button><button type="button" aria-pressed={by === 'lead'} onClick={() => setBy('lead')}>고객별</button></span>
        <span className="jr-acts">
          <button type="button" className="btn-ghost sm" onClick={csv} disabled={!shown.length}>CSV 내려받기</button>
          <button type="button" className="btn-ghost sm" onClick={toSheet} disabled={busy}>{busy ? '보내는 중…' : '구글 시트로 보내기'}</button>
        </span>
      </div>

      {Object.keys(total).length > 0 && (
        <section className="card jr-total">
          <b>분류별 한 일 · {shown.length}일치</b>
          {JCATS.filter((c) => total[c.k]).map((c) => (
            <div key={c.k} className="jr-row"><span>{c.n}</span><i style={{ width: `${(total[c.k] / max) * 100}%` }} className={`c-${c.k}`} /><b>{total[c.k]}</b></div>
          ))}
        </section>
      )}

      {by === 'lead' ? <ByCustomer ctx={ctx} journals={shown} /> : shown.length ? shown.map((j) => {
        const by = {}; (j.items || []).filter((i) => i.done).forEach((i) => (by[i.cat] ||= []).push(i))
        return (
          <article key={j.id || `${j.uid}_${j.date}`} className="card jr-card">
            <div className="jr-h"><b>{dayName(j.date)}</b>{(ctx.isAdmin || who === 'all') && <span className="muted">{j.name || ctx.nameOf(j.uid)}</span>}
              <span className="jr-sum">{JCATS.filter((c) => j.counts?.[c.k]).map((c) => <span key={c.k} className={`jr-cat c-${c.k}`}>{c.n} {j.counts[c.k]}</span>)}</span>
              {j.uid === ctx.user.id && j.date >= addDays(todayStr(), -1) && <button type="button" className="link small" onClick={() => setEdit(j.date)}>고치기</button>}
            </div>
            {JCATS.filter((c) => by[c.k]).map((c) => (
              <div key={c.k} className="jr-grp"><span className={`jr-cat c-${c.k}`}>{c.n}</span><ul>{by[c.k].map((i, k) => <li key={k}>{i.text}{i.auto && <small className="muted"> · 자동</small>}</li>)}</ul></div>
            ))}
            {j.issue && <p className="jr-note"><b>공유·이슈</b> {j.issue}</p>}
            {j.tomorrow && <p className="jr-note"><b>내일</b> {j.tomorrow}</p>}
          </article>
        )
      }) : <Empty title="아직 일지가 없어요">알프스 워크에 들어오면 업무일지 창이 떠요. 오늘 남긴 통화·미팅·일정으로 미리 채워져 있어서 체크만 하고 저장하면 돼요.</Empty>}

      {edit && <JournalSheet ctx={ctx} date={edit} journals={rows} onClose={() => setEdit(null)} />}
    </div>
  )
}

/** 고객별로 모아 보기 — 누르면 고객 카드 */
function ByCustomer({ ctx, journals }) {
  const groups = journalByCustomer(journals)
  if (!groups.length) return <Empty title="고객이 연결된 항목이 없어요">업무일지를 쓸 때 항목마다 '고객' 칸을 채우면 여기서 고객별로 모여요. (통화·미팅 기록에서 자동으로 채워진 항목은 고객이 이미 연결돼 있어요)</Empty>
  return groups.map((g) => (
    <article key={g.leadId} className="card jr-card">
      <div className="jr-h"><button type="button" className="link" onClick={() => ctx.openLead(g.leadId)}><b>{g.leadName || '고객'}</b></button><span className="muted small">{g.items.length}건 · 최근 {dayName(g.items[0].date)}</span></div>
      <ul className="jr-lead">{g.items.map((i, k) => <li key={k}><small className="muted">{dayName(i.date)} · {i.name}</small> <span className={`jr-cat c-${i.cat}`}>{JCAT[i.cat]?.n}</span> {i.text}</li>)}</ul>
    </article>
  ))
}

/** 접속 팝업을 띄울지: 오전엔 어제 일지가 없으면 어제, 아니면 오늘 일지가 없을 때 */
export function journalDue(mine, snoozed) {
  const n = kst()
  const has = (d) => mine.some((j) => j.date === d)
  const y = addDays(n.date, -1)
  const date = n.hm < 12 * 60 && !has(y) ? y : n.date
  return !has(date) && !snoozed(date) ? date : null
}
export { JCAT }
