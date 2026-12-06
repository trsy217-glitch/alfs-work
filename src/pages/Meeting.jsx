import { useEffect, useState } from 'react'
import { minutesApi } from '../store.js'
import { fmtAgo, todayStr, dayLabel } from '../../shared/time.js'
import { Empty, Sheet } from '../ui.jsx'

/* 팀회의 — 안건·날짜·기록, 팀원 읽음 체크, 수정·피드백 */
export default function Meeting({ ctx }) {
  const [rows, setRows] = useState(null)
  const [openId, setOpenId] = useState(null)
  const [writing, setWriting] = useState(null) // null | 'new' | minute
  useEffect(() => minutesApi.watch(setRows), [])
  const team = ctx.people
  const list = (rows || []).slice().sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))
  const open = list.find((m) => m.id === openId)
  const unread = list.filter((m) => !m.reads?.[ctx.user.id]).length

  if (open) return <Detail m={open} ctx={ctx} team={team} onBack={() => setOpenId(null)} onEdit={() => setWriting(open)} writing={writing} setWriting={setWriting} />

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">팀회의 기록</h1>
        {unread > 0 && <span className="pill tone-amber">안 읽음 {unread}</span>}
      </div>
      {rows === null ? <p className="muted center pad">불러오는 중…</p> : !list.length
        ? <Empty title="아직 회의 기록이 없어요">아래 '회의 기록 쓰기'로 날짜·안건·기록을 남기면 팀원 모두가 보고 읽음 체크와 피드백을 남길 수 있어요.</Empty>
        : (
          <div className="list">
            {list.map((m) => {
              const read = team.filter((p) => m.reads?.[p.id]).length
              const fb = (m.notes || []).filter((n) => n.kind === 'feedback').length
              const mine = !!m.reads?.[ctx.user.id]
              return (
                <button type="button" key={m.id} className="xrow" onClick={() => setOpenId(m.id)}>
                  <span className={`xthumb mtg-date ${mine ? '' : 'is-new'}`}><b>{m.date.slice(8)}</b><small>{Number(m.date.slice(5, 7))}월</small></span>
                  <span className="xmid">
                    <span className="xt">{!mine && <i className="dot-new" aria-label="안 읽음" />}{m.title}</span>
                    <span className="xs">{(m.agenda || []).length ? `안건 ${m.agenda.length}개 · ` : ''}{ctx.nameOf(m.createdBy)} · {fmtAgo(m.updatedAt)}{m.updatedBy && m.updatedBy !== m.createdBy ? ' 수정' : ''}</span>
                  </span>
                  <span className="xr">
                    <span className="xs num">읽음 {read}/{team.length}</span>
                    {fb > 0 && <span className="xpill st-pending">피드백 {fb}</span>}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      <div className="dock"><button type="button" className="btn-primary dock-btn" onClick={() => setWriting('new')}>회의 기록 쓰기</button></div>
      {writing && <Write ctx={ctx} team={team} m={writing === 'new' ? null : writing} onClose={() => setWriting(null)} onSaved={(id) => { setWriting(null); if (id) setOpenId(id) }} />}
    </div>
  )
}

function Detail({ m, ctx, team, onBack, onEdit, writing, setWriting }) {
  const [view, setView] = useState('body')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const uid = ctx.user.id
  const read = !!m.reads?.[uid]
  const notes = (m.notes || []).slice().sort((a, b) => b.at.localeCompare(a.at))
  const fbCount = notes.filter((n) => n.kind === 'feedback').length
  const readers = team.filter((p) => m.reads?.[p.id])
  const canDelete = ctx.isAdmin || m.createdBy === uid

  const markRead = async () => { try { await minutesApi.read(ctx.user, m); ctx.say('읽음으로 체크했어요') } catch { ctx.say('체크하지 못했어요') } }
  const sendFb = async () => {
    if (!text.trim()) return
    setBusy(true)
    try { await minutesApi.feedback(ctx.user, m, text.trim()); if (!read) await minutesApi.read(ctx.user, m); setText(''); ctx.say('피드백을 남겼어요') }
    catch { ctx.say('남기지 못했어요') } finally { setBusy(false) }
  }

  return (
    <div className="stack">
      <button type="button" className="link" onClick={onBack}>‹ 회의 목록</button>
      <div className="mtg-head">
        <span className="muted small">{dayLabel(m.date)} · {ctx.nameOf(m.createdBy)} 작성</span>
        <h1 className="h">{m.title}</h1>
        {(m.attendees || []).length > 0 && <p className="xs muted">참석 · {m.attendees.map((id) => ctx.nameOf(id)).join(', ')}</p>}
      </div>

      <div className="seg seg-3 seg-top" role="tablist">
        <button type="button" role="tab" aria-pressed={view === 'body'} onClick={() => setView('body')}>안건·기록</button>
        <button type="button" role="tab" aria-pressed={view === 'read'} onClick={() => setView('read')}>읽음 {readers.length}/{team.length}</button>
        <button type="button" role="tab" aria-pressed={view === 'notes'} onClick={() => setView('notes')}>수정·피드백 {notes.length || ''}</button>
      </div>

      {view === 'body' && (
        <>
          {(m.agenda || []).length > 0 && (
            <section className="card">
              <b className="small">안건</b>
              <ol className="mtg-agenda">{m.agenda.map((a, i) => <li key={i}>{a}</li>)}</ol>
            </section>
          )}
          <section className="card mtg-body"><b className="small">회의 기록</b><div className="mtg-text">{m.body || <span className="muted">기록이 비어 있어요.</span>}</div></section>
          {m.updatedBy && m.updatedAt !== m.createdAt && <p className="xs muted">마지막 수정 · {ctx.nameOf(m.updatedBy)} {fmtAgo(m.updatedAt)}</p>}
          <div className="btn-row">
            {read ? <span className="btn-ghost mtg-done" aria-label="읽음 체크 완료">✓ 읽음 체크 완료</span> : <button type="button" className="btn-primary" onClick={markRead}>다 읽었어요 (읽음 체크)</button>}
            <button type="button" className="btn-ghost" onClick={onEdit}>내용 수정</button>
            <button type="button" className="btn-ghost" onClick={() => setView('notes')}>피드백 남기기</button>
          </div>
          {canDelete && <button type="button" className="link danger" onClick={async () => { if (!sure) return setSure(true); try { await minutesApi.remove(m); ctx.say('삭제했어요'); onBack() } catch { ctx.say('삭제하지 못했어요') } }}>{sure ? '한 번 더 누르면 삭제돼요' : '이 회의 기록 삭제'}</button>}
        </>
      )}

      {view === 'read' && (
        <div className="list">
          {team.map((p) => {
            const at = m.reads?.[p.id]
            return (
              <div key={p.id} className="xrow mtg-reader">
                <span className={`xthumb ${at ? 'is-read' : 'is-unread'}`}>{at ? '✓' : '—'}</span>
                <span className="xmid"><span className="xt">{p.name}{p.title && <small className="muted"> · {p.title}</small>}</span><span className="xs">{at ? `${fmtAgo(at)} 읽음` : '아직 안 읽음'}</span></span>
              </div>
            )
          })}
          {!read && <button type="button" className="btn-primary" onClick={markRead}>나도 읽음 체크</button>}
        </div>
      )}

      {view === 'notes' && (
        <>
          <div className="mtg-fb-form">
            <textarea className="inp" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="빠진 내용, 고칠 점, 의견을 남겨 주세요. 예: 3번 안건 담당은 김과장으로 정정" />
            <div className="btn-row">
              <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={sendFb}>{busy ? '남기는 중…' : '피드백 남기기'}</button>
              <button type="button" className="btn-ghost" onClick={onEdit}>내용 직접 수정</button>
            </div>
          </div>
          <p className="muted small">피드백 {fbCount}개 · 수정 {notes.length - fbCount}번 — 내용을 고치면 무엇을 고쳤는지 여기에 자동으로 남아요.</p>
          <div className="list">
            {!notes.length ? <Empty title="아직 수정·피드백이 없어요" /> : notes.map((n) => (
              <div key={n.id} className={`card mtg-note ${n.kind}`}>
                <span className="xs"><b>{ctx.nameOf(n.by)}</b> · {n.kind === 'edit' ? '수정' : '피드백'} · {fmtAgo(n.at)}</span>
                <span className="mtg-text">{n.text}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {writing && writing !== 'new' && <Write ctx={ctx} team={team} m={writing} onClose={() => setWriting(null)} onSaved={() => setWriting(null)} />}
    </div>
  )
}

function Write({ ctx, team, m, onClose, onSaved }) {
  const [date, setDate] = useState(m?.date || todayStr())
  const [title, setTitle] = useState(m?.title || '')
  const [agenda, setAgenda] = useState((m?.agenda || []).join('\n'))
  const [body, setBody] = useState(m?.body || '')
  const [att, setAtt] = useState(m?.attendees || team.map((p) => p.id))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const toggle = (id) => setAtt((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]))

  const submit = async () => {
    if (!title.trim()) return setErr('회의 제목(대표 안건)을 적어 주세요.')
    setBusy(true); setErr('')
    const items = agenda.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 20)
    const data = { date, title: title.trim().slice(0, 60), agenda: items.map((s) => s.slice(0, 120)), body: body.trim().slice(0, 8000), attendees: att }
    try {
      if (!m) { const r = await minutesApi.add(ctx.user, data); ctx.say('회의 기록을 저장했어요'); onSaved(r.id); return }
      const changed = [
        m.title !== data.title && '제목', m.date !== data.date && '날짜', (m.agenda || []).join('\n') !== data.agenda.join('\n') && '안건',
        (m.body || '') !== data.body && '기록', (m.attendees || []).join() !== data.attendees.join() && '참석자',
      ].filter(Boolean)
      if (!changed.length) { onClose(); return }
      await minutesApi.edit(ctx.user, m, data, `${changed.join('·')} 수정`)
      ctx.say('수정했어요 · 수정 내역에 남겼어요'); onSaved()
    } catch { setErr('저장하지 못했어요. Firestore 규칙이 게시됐는지 확인하고 다시 눌러 주세요.') } finally { setBusy(false) }
  }

  return (
    <Sheet title={m ? '회의 기록 수정' : '회의 기록 쓰기'} onClose={onClose} busy={busy} onSubmit={submit}>
      <label className="field"><span>날짜</span><input type="date" className="inp" value={date} onChange={(e) => setDate(e.target.value || todayStr())} /></label>
      <label className="field"><span>회의 제목 (대표 안건)</span><input className="inp" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 12월 첫째 주 영업 회의" /></label>
      <label className="field"><span>안건 (한 줄에 하나)</span><textarea className="inp" rows={4} value={agenda} onChange={(e) => setAgenda(e.target.value)} placeholder={'예비샵 3곳 진행 상황\n12월 체험 행사 일정\n미네랄 재고 발주'} /></label>
      <label className="field"><span>회의 기록</span><textarea className="inp" rows={8} maxLength={8000} value={body} onChange={(e) => setBody(e.target.value)} placeholder={'결정된 것, 할 일과 담당, 다음 회의까지 할 것을 적어 주세요.\n예) 1. 상수 웰니스룸 → 파트너샵 전환 (담당 박팀장)'} /></label>
      <div className="field"><span>참석자</span>
        <div className="chips-wrap">{team.map((p) => <button type="button" key={p.id} className="chip" aria-pressed={att.includes(p.id)} onClick={() => toggle(p.id)}>{p.name}</button>)}</div>
      </div>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}
