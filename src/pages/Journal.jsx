import { useEffect, useMemo, useState } from 'react'
import { JCATS, JCAT, JSECS, autoItems, classify, journalCsv, journalItems, journalRow, journalByCustomer, newItemId } from '../../shared/journal.js'
import { salesTeam } from '../../shared/handoff.js'
import { addDays, kst, todayStr } from '../../shared/time.js'
import { act, callAgent, journalApi, jobsApi, stockApi } from '../store.js'
import { Sheet, Empty } from '../ui.jsx'

const dayName = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))} (${'일월화수목금토'[new Date(`${d}T00:00:00Z`).getUTCDay()]})`

const STAGE_SCOUT = ['new', 'called', 'hold', 'undecided']
const iso = () => new Date().toISOString()
const when = (at) => (at ? `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))} ${at.slice(11, 16)}` : '')
const blank = (sec) => ({ id: newItemId(), sec, text: '', cat: sec === 'lead' ? 'sales' : 'etc', done: sec === 'lead', auto: false })

/** 업무일지 쓰기 — 접속하면 뜨는 팝업 · 모아보기에서도 엶
 *  ① 고객 선택  ② 오늘 한 주요업무  ③ 공유·특이사항  ④ 내일 예정 업무 — 저장하면 구글 시트(내 탭)에 바로 쌓여요 */
export function JournalSheet({ ctx, date: date0, journals = [], onClose, onLater }) {
  const today = todayStr()
  const [date, setDate] = useState(date0 || today)
  const prev = journals.find((j) => j.uid === ctx.user.id && j.date === date)
  const yday = journals.find((j) => j.uid === ctx.user.id && j.date === addDays(date, -1))
  const [jobs, setJobs] = useState([])
  const [stock, setStock] = useState([])
  useEffect(() => jobsApi.watch(setJobs), [])
  useEffect(() => stockApi.watch(setStock), [])
  // 새로 쓸 때: 그날 기록으로 ①·② 자동 채움 + 어제 적은 '④ 내일 예정'을 ② 진행중으로
  const auto = useMemo(() => {
    const a = autoItems(ctx.user.id, date, { activity: ctx.data.activity, events: ctx.data.events, jobs, stockMoves: stock })
    const carry = yday ? journalItems(yday).filter((i) => i.sec === 'next').map((i) => ({ ...i, id: newItemId(), sec: 'work', done: false, auto: false, note: '어제 예정' })) : []
    return [...a, ...carry]
  }, [ctx.user.id, date, ctx.data.activity, ctx.data.events, jobs, stock, yday])
  const [items, setItems] = useState(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState('')   // 미팅 일정 칸을 연 항목
  useEffect(() => { setItems(prev ? journalItems(prev) : null) }, [date, prev?.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = items ?? auto
  const setList = (f) => setItems((cur) => f(cur ?? auto))
  const upd = (id, patch) => setList((l) => l.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const del = (id) => setList((l) => l.filter((x) => x.id !== id))
  const addRow = (sec) => setList((l) => [...l, blank(sec)])
  const leads = ctx.data.leads.filter((l) => l.stage !== 'lost')
  const scoutL = leads.filter((l) => STAGE_SCOUT.includes(l.stage)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const otherL = leads.filter((l) => !STAGE_SCOUT.includes(l.stage)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const team = salesTeam(ctx.people)

  const save = async () => {
    const rows = list.filter((i) => i.text.trim() || (i.sec === 'lead' && i.leadId))
    if (!rows.length) return ctx.say('한 줄 이상 적어 주세요')
    if (list.some((i) => i.sec === 'lead' && !i.leadId && i.text.trim())) return ctx.say('① 고객 칸에서 고객을 골라 주세요')
    if (list.some((i) => i.sec === 'lead' && i.at && i.at < `${today}T00:00`)) return ctx.say('미팅 일정은 오늘 이후로 잡아 주세요')
    setBusy(true)
    try {
      let booked = 0, noted = 0
      const out = []
      for (const it of rows) {
        const l = it.leadId ? ctx.data.leads.find((x) => x.id === it.leadId) : null
        if (l && it.sec === 'lead' && it.at && it.at !== it.booked) {
          // 미팅 일정 → 고객 카드 '미팅 예약' + 영업부 전달 (영업부 모두가 확인 체크)
          const text = it.text.trim() || '업무일지에서 미팅 잡음'
          await act(ctx.user, l, { type: 'book', apptAt: it.at, place: '', text: `업무일지 · ${text}` }, {
            appt: { at: it.at, place: l.appt?.place || '', reminded: false }, apptAck: false, nextCall: null,
            stage: ['new', 'called', 'met', 'hold', 'undecided'].includes(l.stage) ? 'booked' : l.stage,
            handoff: { at: it.at, by: ctx.user.id, byName: ctx.me.name, text: text.slice(0, 300), date, createdAt: iso(), acks: {} },
          })
          out.push({ ...it, booked: it.at, sent: true }); booked++
        } else if (l && !it.auto && !it.sent && it.text.trim()) {
          await act(ctx.user, l, { type: 'note', text: `업무일지 · ${it.text.trim()}` }); out.push({ ...it, sent: true }); noted++
        } else out.push(it)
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
    <Sheet title={`📝 업무일지 · ${ctx.me.name}`} onClose={onLater || onClose} busy={busy} onSubmit={save} submitLabel="저장 (시트에도 바로)" wide>
      <div className="seg seg-sm">
        {[addDays(today, -1), today].map((d) => <button type="button" key={d} aria-pressed={date === d} onClick={() => setDate(d)}>{d === today ? '오늘' : '어제'} {dayName(d)}</button>)}
      </div>
      <p className="hint">{prev ? '저장된 일지를 고치는 중이에요.' : '오늘 남긴 통화·미팅·일정과 어제 적은 내일 예정 업무로 미리 채워 두었어요.'} 한 줄씩 쓰고, 저장하면 구글 시트의 내 탭에 날짜별로 쌓여요.</p>

      <section className="jr-sec s-lead">
        <h3>① 고객 선택 <small>고객을 고르고 한 줄 · 미팅을 잡으면 영업부({team.map((m) => m.name).join(', ') || '영업'})에 전달돼요</small></h3>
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
            <button type="button" className="x" aria-label="지우기" onClick={() => del(it.id)}>×</button>
          </div>
        ))}
        <button type="button" className="jr-plus" onClick={() => addRow('lead')}>+ 고객 추가</button>
      </section>

      <section className="jr-sec s-work">
        <h3>② 오늘 한 주요업무 <small>분류 · 한 줄 · 진행중/완료 · 참고사항</small></h3>
        {sec('work').map((it) => (
          <div key={it.id} className="jr-line">
            <select className="inp jr-c" value={it.cat} aria-label="분류" onChange={(e) => upd(it.id, { cat: e.target.value })}>{JCATS.map((c) => <option key={c.k} value={c.k}>{c.n}</option>)}</select>
            <input className="inp jr-t" value={it.text} maxLength={200} placeholder="예: 블로그 글 1건 발행" onChange={(e) => upd(it.id, { text: e.target.value })} onBlur={(e) => !it.auto && it.cat === 'etc' && upd(it.id, { cat: classify(e.target.value) })} />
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
        const its = journalItems(j)
        return (
          <article key={j.id || `${j.uid}_${j.date}`} className="card jr-card">
            <div className="jr-h"><b>{dayName(j.date)}</b>{(ctx.isAdmin || who === 'all') && <span className="muted">{j.name || ctx.nameOf(j.uid)}</span>}
              <span className="jr-sum">{JCATS.filter((c) => j.counts?.[c.k]).map((c) => <span key={c.k} className={`jr-cat c-${c.k}`}>{c.n} {j.counts[c.k]}</span>)}</span>
              {j.uid === ctx.user.id && j.date >= addDays(todayStr(), -1) && <button type="button" className="link small" onClick={() => setEdit(j.date)}>고치기</button>}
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
