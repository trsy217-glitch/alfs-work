import { useEffect, useMemo, useState } from 'react'
import { JCATS, JCAT, JSECS, autoItems, classify, journalCsv, journalItems, journalRow, journalByCustomer, journalLeadWarnings, moveToWork, newItemId } from '../../shared/journal.js'
import { salesTeam, bookingFields } from '../../shared/handoff.js'
import { LeadForm } from './Leads.jsx'
import { addDays, kst, todayStr } from '../../shared/time.js'
import { act, callAgent, journalApi, jobsApi, stockApi } from '../store.js'
import { Sheet, Empty } from '../ui.jsx'

const dayName = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${'일월화수목금토'[new Date(`${d}T00:00:00Z`).getUTCDay()]})`

const STAGE_SCOUT = ['new', 'called', 'hold', 'undecided']
const iso = () => new Date().toISOString()
const when = (at) => (at ? `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))} ${at.slice(11, 16)}` : '')
const blank = (sec) => ({ id: newItemId(), sec, text: '', cat: sec === 'lead' ? 'sales' : 'etc', done: sec === 'lead', auto: false })
// '+ 새 고객 바로 등록'에서 매장 이름으로 미리 채울 값 (통화 메모의 앞부분만)
const suggestLeadName = (text = '') => String(text).split(/\s*[—\-–/:]\s*/)[0].trim().slice(0, 40)

/** 업무일지 쓰기 — 접속하면 뜨는 팝업 · 모아보기에서도 엶
 *  ① 고객 선택  ② 오늘 한 주요업무  ③ 공유·특이사항  ④ 내일 예정 업무 — 저장하면 구글 시트(내 탭)에 바로 쌓여요 */
export function JournalSheet({ ctx, date: date0, journals = [], onClose, onLater, target }) {
  const today = todayStr()
  const ownerId = target?.uid || ctx.user.id
  const editingOther = ownerId !== ctx.user.id
  const [date, setDate] = useState(date0 || today)
  const prev = journals.find((j) => j.uid === ownerId && j.date === date)
  const yday = journals.find((j) => j.uid === ownerId && j.date === addDays(date, -1))
  const [jobs, setJobs] = useState([])
  const [stock, setStock] = useState([])
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => stockApi.watch(setStock), [])
  // 새로 쓸 때: 그날 기록으로 ①·② 자동 채움 + 어제 적은 '④ 내일 예정'을 ② 진행중으로
  const auto = useMemo(() => {
    const a = autoItems(ownerId, date, { activity: ctx.data.activity, events: ctx.data.events, jobs, stockMoves: stock })
    const carry = yday ? journalItems(yday).filter((i) => i.sec === 'next').map((i) => ({ ...i, id: newItemId(), sec: 'work', done: false, auto: false, note: '어제 예정' })) : []
    return [...a, ...carry]
  }, [ownerId, date, ctx.data.activity, ctx.data.events, jobs, stock, yday])
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState('')   // 미팅 일정 칸을 연 항목
  const [warn, setWarn] = useState(null)   // ① 고객 오입력 의심 — 저장 전 확인
  const [newLead, setNewLead] = useState(null)   // '+ 새 고객 바로 등록' — { itemId, name }
  useEffect(() => { setItems(prev ? journalItems(prev) : null); setWarn(null) }, [date, prev?.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = items ?? auto
  const setList = (f) => setItems((cur) => f(cur ?? auto))
  const upd = (id, patch) => setList((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const del = (id) => setList((l) => l.filter((x) => x.id !== id))
  const addRow = (sec) => setList((l) => [...l, blank(sec)])
  const leads = ctx.data.leads.filter((l) => l.stage !== 'lost')
  const scoutL = leads.filter((l) => STAGE_SCOUT.includes(l.stage)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const otherL = leads.filter((l) => !STAGE_SCOUT.includes(l.stage)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const team = salesTeam(ctx.people)

  const save = async (force = false) => {
    const rows = list.filter((i) => i.text.trim() || (i.sec === 'lead' && i.leadId))
    if (!rows.length) return ctx.say('한 줄 이상 적어 주세요')
    if (list.some((i) => i.sec === 'lead' && !i.leadId && i.text.trim())) return ctx.say("① 고객 칸에서 고객을 골라 주세요 — 새 샵이면 '+ 새 고객'으로 카드를 만들고, 단순 TM 콜 메모는 ②로 옮겨 주세요")
    if (!editingOther && list.some((i) => i.sec === 'lead' && i.at && i.at < `${today}T00:00`)) return ctx.say('미팅 일정은 오늘 이후로 잡아 주세요')
    // ① 고객 오입력 안전장치 — 다른 매장명이 섞였거나 매장 이름만 적힌 것 같으면 한 번 더 확인
    if (!force && !editingOther) {
      const w = journalLeadWarnings(rows, ctx.data.leads)
      if (w.length) { setWarn(w); return }
    }
    setWarn(null); setBusy(true)
    try {
      if (editingOther) {
        // 대표가 팀원 일지 고치기 — 서버(대표 전용). ① 고객에서 빠진 항목이 남긴 '업무일지 · …' 기록 사본도 함께 정리
        const out = rows.map((it) => { const l = it.leadId ? ctx.data.leads.find((x) => x.id === it.leadId) : null; return l && it.sec === 'lead' ? { ...it, leadName: l.name } : it })
        const r = await callAgent('journalSave', { uid: ownerId, date, items: out })
        if (r.error || r.offline) { ctx.say(r.reason || r.error || '저장하지 못했어요'); return }
        if (r.ok) callAgent('journalSheet', { ids: [`${ownerId}_${date}`] }).catch(() => {})
        ctx.say(`${dayName(date)} ${target?.name || '팀원'} 님 업무일지를 고쳤어요${r.removedActivity ? ` · 잘못 붙었던 기록 사본 ${r.removedActivity}건 정리` : ''}`)
        onClose(); return
      }
      let booked = 0, noted = 0
      const out = []
      for (const it of rows) {
        const l = it.leadId ? ctx.data.leads.find((x) => x.id === it.leadId) : null
        if (l && it.sec === 'lead' && it.at && it.at !== it.booked) {
          // 미팅 일정 — 고객 카드의 '미팅 예약'과 같은 값: 미팅 일정 + 영업부 전달 보드 + 영업부 텔레그램 알림이 한 번에
          const text = it.text.trim() || '업무일지에서 미팅 잡음'
          const { patch, selfOnly } = bookingFields({ l, user: ctx.user, me: ctx.me, at: it.at, place: '', text, date })
          await act(ctx.user, l, { type: 'book', apptAt: it.at, place: '', text: `업무일지 · ${text}` }, patch)
          if (!selfOnly) callAgent('notify', { kind: 'booking', leadId: l.id })
          out.push({ ...it, leadId: l.id, leadName: l.name, booked: it.at, sent: true }); booked++
        } else if (l && !it.auto && !it.sent && it.text.trim()) {
          await act(ctx.user, l, { type: 'note', text: `업무일지 · ${it.text.trim()}` }); out.push({ ...it, leadId: l.id, leadName: l.name, sent: true }); noted++
        } else out.push(l && it.sec === 'lead' ? { ...it, leadName: l.name } : it)
      }
      const row = journalRow({ uid: ctx.user.id, name: ctx.me.name, date, items: out })
      const id = await journalApi.save(ctx.user, row)
      callAgent('journalSheet', { ids: [id] })   // 구글 시트 '번호. 이름 업무일지' 탭에 바로 — 설정 안 됐으면 조용히 넘어감
      ctx.say(`${dayName(date)} 업무일지를 저장했어요${booked ? ` · 미팅 ${booked}건 영업부 전달` : ''}${noted ? ` · 고객 카드 ${noted}곳 기록` : ''}`)
      onClose()
    } catch { ctx.say('저장하지 못했어요. 네트워크와 Firestore 규칙 게시를 확인해 주세요') } finally { setBusy(false) }
  }

  const Status = ({ it }) => (
    <button type="button" className={`jr-st ${it.done ? 'on' : ''}`} onClick={() => upd(it.id, { done: !it.done })} aria-label="진행중·완료 바꾸기">{it.done ? '완료' : '진행중'}</button>
  )
  const sec = (k) => list.filter((i) => i.sec === k)
  return (
    <Sheet title={editingOther ? `📝 ${target?.name || '팀원'} 님 업무일지 고치기 · ${dayName(date)}` : `📝 업무일지 · ${ctx.me.name}`} onClose={onLater || onClose} busy={busy} onSubmit={() => save()} submitLabel={editingOther ? '고친 내용 저장' : '저장 (시트에도 바로)'} wide>
      {editingOther
        ? <p className="hint">대표가 {target?.name || '팀원'} 님의 {dayName(date)} 일지를 고치는 중이에요. ① 고객에 잘못 연결된 메모는 '②로 옮기기'를 누르면 고객 연결이 끊기고 ② 주요업무로 옮겨져요. 저장하면 잘못 붙어 있던 기록 사본도 함께 정리돼요.</p>
        : (
          <div className="seg seg-sm">
            {[addDays(today, -1), today].map((d) => <button type="button" key={d} aria-pressed={date === d} onClick={() => setDate(d)}>{d === today ? '오늘' : '어제'} {dayName(d)}</button>)}
          </div>
        )}
      {!editingOther && <p className="hint">{prev ? '저장된 일지를 고치는 중이에요.' : '오늘 남긴 통화·미팅·일정과 어제 적은 내일 예정 업무로 미리 채워 두었어요.'} 한 줄씩 쓰고, 저장하면 구글 시트의 내 탭에 날짜별로 쌓여요.</p>}

      <section className="jr-sec s-lead">
        <h3>① 고객 선택 <small>고객카드가 있는 고객만 고르세요. 새 샵은 '+ 새 고객'으로 카드를 만들고, 아직 카드로 안 만들 단순 TM 콜 메모는 ② 주요업무에 적어요. 미팅을 잡으면 영업부({team.map((m) => m.name).join(', ') || '영업'})에 전달돼요</small></h3>
        {sec('lead').map((it) => (
          <div key={it.id} className="jr-line">
            <select className="inp jr-lead" value={it.leadId || ''} disabled={!!it.booked} aria-label="고객" onChange={(e) => { const l = ctx.data.leads.find((x) => x.id === e.target.value); upd(it.id, { leadId: l?.id || null, leadName: l?.name || '' }) }}>
              <option value="">고객 고르기</option>
              {it.leadId && !leads.some((l) => l.id === it.leadId) && <option value={it.leadId}>{it.leadName}</option>}
              {scoutL.length > 0 && <optgroup label="발굴 고객">{scoutL.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
              {otherL.length > 0 && <optgroup label="진행 중 고객">{otherL.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</optgroup>}
            </select>
            <input className="inp jr-t" value={it.text} maxLength={200} placeholder="예: 통화 — 원장님 미네랄 관심 많음" onChange={(e) => upd(it.id, { text: e.target.value })} />
            <Status it={it} />
            {it.booked && it.booked === it.at
              ? <span className="jr-sched" title="영업부에 전달됨">📅 {when(it.at)} · 전달됨</span>
              : open === it.id || it.at
                ? <input type="datetime-local" className="inp jr-at" value={it.at || ''} min={`${today}T00:00`} aria-label="미팅 일정" onChange={(e) => upd(it.id, { at: e.target.value })} />
                : <button type="button" className="jr-meet" disabled={!it.leadId} onClick={() => setOpen(it.id)}>📅 미팅 잡기</button>}
            {!it.booked && <button type="button" className="jr-newlead" onClick={() => setNewLead({ itemId: it.id, name: suggestLeadName(it.text) })} title="고객카드가 없으면 바로 새 고객으로 등록해 연결">+ 새 고객 바로 등록</button>}
            {!it.booked && <button type="button" className="jr-move" onClick={() => upd(it.id, moveToWork(it))} title="② 주요업무(영업)로 옮기기 — 이 고객 카드와의 연결을 끊어요">②로 옮기기</button>}
            <button type="button" className="x" aria-label="지우기" onClick={() => del(it.id)}>×</button>
          </div>
        ))}
        <button type="button" className="jr-plus" onClick={() => addRow('lead')}>+ 고객 추가</button>
      </section>

      <section className="jr-sec s-work">
        <h3>② 오늘 한 주요업무 <small>분류 · 한 줄 · 진행중/완료 · 참고사항 — 고객카드가 없는 신규 샵 TM 콜 메모도 여기에</small></h3>
        {sec('work').map((it) => (
          <div key={it.id} className="jr-line">
            <select className="inp jr-c" value={it.cat} aria-label="분류" onChange={(e) => upd(it.id, { cat: e.target.value })}>{JCATS.map((c) => <option key={c.k} value={c.k}>{c.n}</option>)}</select>
            <input className="inp jr-t" value={it.text} maxLength={200} placeholder="예: 블로그 글 1건 발행 · 새 샵 TM 콜 메모" onChange={(e) => upd(it.id, { text: e.target.value })} onBlur={(e) => !it.auto && it.cat === 'etc' && upd(it.id, { cat: classify(e.target.value) })} />
            <Status it={it} />
            <input className="inp jr-n" value={it.note || ''} maxLength={300} placeholder="참고사항" onChange={(e) => upd(it.id, { note: e.target.value })} />
            <button type="button" className="x" aria-label="지우기" onClick={() => del(it.id)}>×</button>
          </div>
        ))}
        <button type="button" className="jr-plus" onClick={() => addRow('work')}>+ 업무 추가</button>
      </section>

      <section className="jr-sec s-share">
        <h3>③ 공유 · 특이사항 <small>다른 사람에게 알릴 일 — 이름을 쓰면 그 사람 브리핑에 들어가요</small></h3>
        {sec('share').map((it) => (
          <div key={it.id} className="jr-line">
            <input className="inp jr-t" value={it.text} maxLength={200} placeholder="예: 상암 필라테스 시음 확정 → 이자원님 6병 준비" onChange={(e) => upd(it.id, { text: e.target.value })} />
            <input className="inp jr-n" value={it.note || ''} maxLength={300} placeholder="참고사항" onChange={(e) => upd(it.id, { note: e.target.value })} />
            <button type="button" className="x" aria-label="지우기" onClick={() => del(it.id)}>×</button>
          </div>
        ))}
        <button type="button" className="jr-plus" onClick={() => addRow('share')}>+ 공유 추가</button>
      </section>

      <section className="jr-sec s-next">
        <h3>④ 내일 예정 업무 <small>내일 일지 ②에 '진행중'으로 넘어가고, 아침 브리핑에도 들어가요</small></h3>
        {sec('next').map((it) => (
          <div key={it.id} className="jr-line">
            <input className="inp jr-t" value={it.text} maxLength={200} placeholder="예: 망원 카페 재주문 3병 출고" onChange={(e) => upd(it.id, { text: e.target.value })} />
            <button type="button" className="x" aria-label="지우기" onClick={() => del(it.id)}>×</button>
          </div>
        ))}
        <button type="button" className="jr-plus" onClick={() => addRow('next')}>+ 예정 추가</button>
      </section>

      {warn && (
        <div className="jr-warn" role="alert">
          <b>저장 전 확인해 주세요 — ① 고객에 다른 매장 얘기가 섞였을 수 있어요</b>
          <ul>{warn.map((w, i) => <li key={i}>{w}</li>)}</ul>
          <p className="muted small">다른 고객 카드에 기록이 섞이지 않게, ② 주요업무로 옮기거나 '+ 새 고객 바로 등록'으로 새 카드를 만들어 주세요.</p>
          <div className="jr-warn-acts">
            <button type="button" className="btn-ghost sm" onClick={() => setWarn(null)}>다시 고치기</button>
            <button type="button" className="btn-ghost sm danger" onClick={() => save(true)}>이대로 저장</button>
          </div>
        </div>
      )}
      {onLater && <button type="button" className="link small" onClick={onLater}>나중에 쓰기</button>}
      {newLead && <LeadForm ctx={ctx} preset={{ name: newLead.name, start: 'new' }} onClose={() => setNewLead(null)} onSaved={(id) => {
        const l = ctx.data.leads.find((x) => x.id === id)
        upd(newLead.itemId, { leadId: id, leadName: l?.name || newLead.name })
        setNewLead(null); ctx.say('새 고객 카드를 만들어 ① 고객에 연결했어요')
      }} />}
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
  const toSheet = async () => {   // 지난 일지를 한꺼번에 다시 보내기 (저장할 때는 자동으로 감)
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
        <button type="button" className="btn-primary" onClick={() => setEdit({ date: todayStr(), uid: ctx.user.id, name: ctx.me.name })}>{mine ? '오늘 일지 고치기' : '오늘 일지 쓰기'}</button>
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
        const its = journalItems(j)
        return (
          <article key={j.id || `${j.uid}_${j.date}`} className="card jr-card">
            <div className="jr-h"><b>{dayName(j.date)}</b>{(ctx.isAdmin || who === 'all') && <span className="muted">{j.name || ctx.nameOf(j.uid)}</span>}
              <span className="jr-sum">{JCATS.filter((c) => j.counts?.[c.k]).map((c) => <span key={c.k} className={`jr-cat c-${c.k}`}>{c.n} {j.counts[c.k]}</span>)}</span>
              {(j.uid === ctx.user.id ? j.date >= addDays(todayStr(), -1) : ctx.isAdmin) && <button type="button" className="link small" onClick={() => setEdit({ date: j.date, uid: j.uid, name: j.name || ctx.nameOf(j.uid) })}>{j.uid === ctx.user.id ? '고치기' : '대표 고치기'}</button>}
            </div>
            {JSECS.filter((c) => its.some((i) => i.sec === c.k)).map((c) => (
              <div key={c.k} className={`jr-grp2 s-${c.k}`}><span className="jr-sec-n">{c.n}</span>
                <ul>{its.filter((i) => i.sec === c.k).map((i) => (
                  <li key={i.id}>
                    {['lead', 'work'].includes(i.sec) && <span className={`jr-st sm ${i.done ? 'on' : ''}`}>{i.done ? '완료' : '진행중'}</span>}
                    {i.leadName && <button type="button" className="link" onClick={() => i.leadId && ctx.openLead(i.leadId)}>{i.leadName}</button>} {i.at && <span className="jr-sched">📅 {when(i.at)}</span>} {i.text}
                    {i.note && <small className="muted"> — {i.note}</small>}{i.auto && <small className="muted"> · 자동</small>}
                  </li>
                ))}</ul>
              </div>
            ))}
          </article>
        )
      }) : <Empty title="아직 일지가 없어요">알프스 워크에 들어오면 업무일지 창이 떠요. 오늘 남긴 통화·미팅·일정으로 미리 채워져 있어서 체크만 하고 저장하면 돼요.</Empty>}

      {edit && <JournalSheet ctx={ctx} date={edit.date} target={{ uid: edit.uid, name: edit.name }} journals={rows} onClose={() => setEdit(null)} />}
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
