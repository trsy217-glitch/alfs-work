import { useMemo, useState } from 'react'
import { saveEvent, deleteEvent } from '../store.js'
import { TASK, TASK_TYPES } from '../../shared/constants.js'
import { buildTasks, isMine } from '../../shared/work.js'
import { addDays, dayLabel, dowOf, lastDayOfMonth, shiftMonth, todayStr, weekDays } from '../../shared/time.js'
import { Chips, Icon, PersonPick, Sheet, useSave } from '../ui.jsx'
import TaskRow from '../TaskRow.jsx'

/* 일정 — 주간 시간표(9시 이전 · 9~20시 한 시간 한 줄 · 20시 이후) / 월간 캘린더 / 날짜별 목록 */
// 시간 줄: 'early' = 9시 이전, 9~19 = 그 시각 한 시간, 'late' = 20시 이후
const HOURS = Array.from({ length: 11 }, (_, i) => 9 + i)
const ROWS = ['early', ...HOURS, 'late']
const rowOf = (at) => { const h = Number(at.slice(11, 13)); return h < 9 ? 'early' : h >= 20 ? 'late' : h }
const rowLabel = (r) => (r === 'early' ? '9시 이전' : r === 'late' ? '20시 이후' : `${r < 12 ? '오전' : '오후'} ${r > 12 ? r - 12 : r}시`)
const rowShort = (r) => (r === 'early' ? '~9시' : r === 'late' ? '20시~' : `${r}시`)
const rowAt = (r) => (r === 'early' ? '08:00' : r === 'late' ? '21:00' : `${String(r).padStart(2, '0')}:00`)
const DOW = ['월', '화', '수', '목', '금', '토', '일']

export default function Schedule({ ctx }) {
  const { user, data } = ctx
  const today = todayStr()
  const [view, setView] = useState('week')
  const [base, setBase] = useState(today)
  const [month, setMonth] = useState(today.slice(0, 7))
  const [scope, setScope] = useState(ctx.isAdmin ? 'all' : 'mine')
  const [type, setType] = useState('all')
  const [ev, setEv] = useState(null)
  const all = useMemo(() => buildTasks(data.leads, data.events), [data.leads, data.events])
  const pick = (t) => (scope === 'all' || isMine(t, user.id)) && (type === 'all' || t.type === type)
  const week = weekDays(base)
  const weekShown = all.filter((t) => t.day >= week[0] && t.day <= week[6] && pick(t))
  const clash = useMemo(() => findClash(weekShown.filter((t) => t.type === 'meet' && !t.done)), [weekShown])

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">일정</h1>
        {view !== 'month' ? (
          <div className="weeknav">
            <button type="button" onClick={() => setBase(addDays(base, -7))} aria-label="지난주">‹</button>
            <button type="button" className="link small" onClick={() => setBase(today)}>이번 주</button>
            <button type="button" onClick={() => setBase(addDays(base, 7))} aria-label="다음 주">›</button>
          </div>
        ) : (
          <div className="weeknav">
            <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="지난달">‹</button>
            <button type="button" className="link small" onClick={() => setMonth(today.slice(0, 7))}>이번 달</button>
            <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="다음 달">›</button>
          </div>
        )}
      </div>
      <div className="seg seg-3 seg-top">
        <button type="button" aria-pressed={view === 'week'} onClick={() => setView('week')}>주간 시간표</button>
        <button type="button" aria-pressed={view === 'month'} onClick={() => setView('month')}>월간 캘린더</button>
        <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>날짜별 목록</button>
      </div>
      <p className="muted">{view === 'month' ? `${month.slice(0, 4)}년 ${Number(month.slice(5))}월` : `${dayLabel(week[0])} ~ ${dayLabel(week[6])}`}</p>
      <div className="seg seg-2">
        <button type="button" aria-pressed={scope === 'mine'} onClick={() => setScope('mine')}>내 일정</button>
        <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')}>팀 전체</button>
      </div>
      <Chips scroll value={type} onChange={setType} items={[{ k: 'all', n: '전체' }, ...TASK_TYPES.map((t) => ({ k: t.k, n: t.n }))]} />
      {view !== 'month' && clash.length > 0 && <p className="hint">시간이 겹치는 미팅이 있어요: {clash.map((c) => `${dayLabel(c.day)} ${c.at.slice(11, 16)} ${ctx.nameOf(c.ownerId)}`).join(', ')}</p>}

      {view === 'week' && <WeekGrid week={week} tasks={weekShown} today={today} ctx={ctx} onEvent={setEv} />}
      {view === 'month' && <MonthGrid month={month} tasks={all.filter(pick)} today={today} ctx={ctx} onEvent={setEv} />}
      {view === 'list' && (
        <div className="week">
          {week.map((d) => {
            const items = weekShown.filter((t) => t.day === d)
            return (
              <section key={d} className={`wday ${d === today ? 'is-today' : ''} ${d < today ? 'is-past' : ''}`}>
                <h3>{dayLabel(d)}{d === today && <em>오늘</em>}<span className="count">{items.filter((t) => !t.done).length}</span></h3>
                {items.length ? <div className="tasks">{items.map((t) => <TaskRow key={t.id} t={t} ctx={ctx} onEvent={setEv} />)}</div> : <p className="muted small">일정 없음</p>}
              </section>
            )
          })}
        </div>
      )}
      <p className="muted small">통화·미팅·관리·재발주는 고객 카드에서 정한 일정이 자동으로 들어와요. 세미나·행사·내부 회의는 '일정 추가'나 시간표 줄의 + 로 넣어 주세요.</p>
      <button type="button" className="fab" onClick={() => setEv({})}><Icon k="plus" size={20} /> 일정 추가</button>
      {ev && <EventSheet ctx={ctx} ev={ev} onClose={() => setEv(null)} />}
    </div>
  )
}

/* 주간 시간표 — 한 시간 한 줄. 줄을 누르면 그 시간의 세부 일정이 펼쳐짐 */
function WeekGrid({ week, tasks, today, ctx, onEvent }) {
  const [open, setOpen] = useState(null)
  const nowRow = rowOf(`${today}T${new Date().toTimeString().slice(0, 5)}`)
  return (
    <div className="tgrid" role="table" aria-label="주간 시간표">
      <div className="tg-row tg-head" role="row">
        <span className="tg-time" role="columnheader" />
        {week.map((d, i) => <span key={d} role="columnheader" className={`tg-day ${d === today ? 'is-today' : ''}`}><b>{DOW[i]}</b>{Number(d.slice(8))}</span>)}
      </div>
      {ROWS.map((r) => {
        const inRow = tasks.filter((t) => rowOf(t.at) === r)
        const isOpen = open === r
        const edge = r === 'early' || r === 'late'
        return (
          <div key={r} className={`tg-block ${isOpen ? 'is-open' : ''}`}>
            <button type="button" role="row" className={`tg-row ${edge ? 'tg-edge' : ''} ${inRow.length ? 'has' : ''} ${week.includes(today) && r === nowRow ? 'is-now' : ''}`} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r)}>
              <span className="tg-time" role="rowheader" title={rowLabel(r)}>{rowShort(r)}</span>
              {week.map((d) => {
                const cell = inRow.filter((t) => t.day === d)
                return (
                  <span key={d} role="cell" className={`tg-cell ${d === today ? 'is-today' : ''}`}>
                    {cell.slice(0, 2).map((t) => <i key={t.id} className={`tg-chip tone-${TASK[t.type].tone} ${t.done ? 'done' : ''}`}>{t.title}</i>)}
                    {cell.length > 2 && <i className="tg-more">+{cell.length - 2}</i>}
                  </span>
                )
              })}
            </button>
            {isOpen && (
              <div className="tg-detail">
                <div className="tg-detail-h"><b>{rowLabel(r)}</b><span className="muted small">{inRow.length ? `이번 주 ${inRow.length}건` : '이번 주 일정 없음'}</span></div>
                {inRow.length > 0 && <div className="tasks">{inRow.map((t) => <TaskRow key={t.id} t={t} ctx={ctx} onEvent={onEvent} showDay />)}</div>}
                <div className="tg-add">
                  <span className="muted small">{edge ? `${r === 'early' ? '오전 9시 이전' : '오후 8시 이후'} 일정 넣기` : '이 시간에 일정 넣기'}</span>
                  <div className="tg-add-days">{week.map((d, i) => <button type="button" key={d} className="chip" onClick={() => onEvent({ at: `${d}T${rowAt(r)}` })}>+ {DOW[i]}</button>)}</div>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* 월간 캘린더 — 날짜를 누르면 그날 일정 */
function MonthGrid({ month, tasks, today, ctx, onEvent }) {
  const first = `${month}-01`
  const start = addDays(first, -((dowOf(first) + 6) % 7))
  const last = lastDayOfMonth(first)
  const span = Math.ceil((Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 864e5) + 1) / 7) * 7
  const days = Array.from({ length: span }, (_, i) => addDays(start, i))
  const [sel, setSel] = useState(today.startsWith(month) ? today : first)
  const picked = sel.startsWith(month) ? sel : first
  const dayTasks = tasks.filter((t) => t.day === picked)
  return (
    <>
      <div className="mgrid" role="grid" aria-label={`${month} 월간 일정`}>
        {DOW.map((w) => <span key={w} className="mg-dow">{w}</span>)}
        {days.map((d) => {
          const items = tasks.filter((t) => t.day === d)
          const out = !d.startsWith(month)
          return (
            <button type="button" key={d} role="gridcell" className={`mg-day ${out ? 'is-out' : ''} ${d === today ? 'is-today' : ''} ${d === picked ? 'is-sel' : ''}`} onClick={() => setSel(d)} aria-label={`${dayLabel(d)} 일정 ${items.length}건`}>
              <b>{Number(d.slice(8))}</b>
              {items.slice(0, 3).map((t) => <i key={t.id} className={`mg-item tone-${TASK[t.type].tone} ${t.done ? 'done' : ''}`}><em>{t.type === 'reorder' ? '' : t.at.slice(11, 16)}</em>{t.title}</i>)}
              {items.length > 3 && <i className="mg-more">+{items.length - 3}</i>}
            </button>
          )
        })}
      </div>
      <section className="wday mg-sel">
        <h3>{dayLabel(picked)}{picked === today && <em>오늘</em>}<span className="count">{dayTasks.filter((t) => !t.done).length}</span></h3>
        {dayTasks.length ? <div className="tasks">{dayTasks.map((t) => <TaskRow key={t.id} t={t} ctx={ctx} onEvent={onEvent} />)}</div> : <p className="muted small">일정 없음</p>}
        <button type="button" className="link" onClick={() => onEvent({ at: `${picked}T10:00` })}>+ 이 날 일정 추가</button>
      </section>
    </>
  )
}

function findClash(meets) {
  const out = []
  for (let i = 0; i < meets.length; i++) for (let j = i + 1; j < meets.length; j++) {
    const a = meets[i], b = meets[j]
    if (a.ownerId && a.ownerId === b.ownerId && a.day === b.day && Math.abs(toMin(a.at) - toMin(b.at)) < 60) out.push(b)
  }
  return out
}
const toMin = (at) => Number(at.slice(11, 13)) * 60 + Number(at.slice(14, 16))

export function EventSheet({ ctx, ev, onClose }) {
  const [f, setF] = useState({ title: ev.title || '', at: ev.at || '', place: ev.place || '', who: ev.who || 'all', note: ev.note || '' })
  const [sure, setSure] = useState(false)
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  return (
    <Sheet title={ev.id ? '일정 수정' : '일정 추가'} onClose={onClose} busy={busy} onSubmit={() => {
      if (!f.title.trim()) return setErr('무슨 일정인지 적어 주세요.')
      if (!f.at) return setErr('날짜·시간을 정해 주세요.')
      save(() => saveEvent(ctx.user, { ...ev, ...f, title: f.title.trim() }), '일정을 저장했어요')
    }}>
      <label className="field"><span>일정</span><input className="inp" value={f.title} maxLength={60} onChange={set('title')} placeholder="예: 오륜미네랄 체험 세미나, 주간 회의" /></label>
      <div className="row2">
        <label className="field"><span>날짜·시간</span><input type="datetime-local" className="inp" value={f.at} onChange={set('at')} /></label>
        <label className="field"><span>누구 일정</span><PersonPick id="evWho" ctx={ctx} allowAll value={f.who} onChange={(v) => setF((s) => ({ ...s, who: v }))} /></label>
      </div>
      <label className="field"><span>장소</span><input className="inp" value={f.place} maxLength={60} onChange={set('place')} /></label>
      <label className="field"><span>메모</span><textarea className="inp" rows={2} value={f.note} maxLength={300} onChange={set('note')} /></label>
      {err && <p className="err">{err}</p>}
      {ev.id && <button type="button" className="link danger" onClick={async () => { if (!sure) return setSure(true); await deleteEvent(ev); ctx.say('일정을 지웠어요'); onClose() }}>{sure ? '한 번 더 누르면 지워져요' : '이 일정 지우기'}</button>}
    </Sheet>
  )
}
