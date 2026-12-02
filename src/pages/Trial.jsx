import { useState } from 'react'
import { act } from '../store.js'
import { ROLES, TRIAL_DAYS, TRIAL_TYPES, TRIAL_TYPE, TRIAL_VIA, TRIAL_VIA_N, trialDay, trialDue } from '../../shared/constants.js'
import { addDays, dayLabel, fmtPhone, todayStr, won } from '../../shared/time.js'
import { Empty, PersonPick, Sheet, moneyInput, parseMoney } from '../ui.jsx'
import { KAKAO_CENTER_URL } from '../config.js'

/* 예비샵 — 계약 협의 뒤 체험·위탁이 들어간 샵. 담당 팀장이 1~7일차 카카오 채널·전화로 체크하고, 파트너샵 또는 미결로 마무리 */
export default function Trial({ ctx }) {
  const leads = ctx.data.leads
  const today = todayStr()
  const [view, setView] = useState('open')
  const [mine, setMine] = useState(ctx.me.role === 'lead')
  const [sheet, setSheet] = useState(null) // { kind: 'check'|'won'|'undecided'|'lead', l, day? }
  const mineOk = (l) => !mine || l.leadId === ctx.user.id
  const open = leads.filter((l) => l.stage === 'trial' && mineOk(l)).sort((a, b) => (a.trial?.start || '').localeCompare(b.trial?.start || ''))
  const done = leads.filter((l) => l.trial?.result && ['won', 'undecided'].includes(l.stage) && mineOk(l)).sort((a, b) => (b.trial?.endAt || '').localeCompare(a.trial?.endAt || ''))
  const dueCount = open.filter((l) => trialDue(l, today).length || trialDay(l, today) > TRIAL_DAYS).length
  const canAct = (l) => ctx.isAdmin || l.leadId === ctx.user.id || (!l.leadId && ctx.me.role === 'lead')

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">예비샵 관리</h1>
        {ctx.me.role !== 'admin' && <label className="toggle-line"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> 내 담당만</label>}
      </div>
      <p className="muted small">계약 협의 뒤 <b>체험·위탁</b>이 들어간 샵이에요. 담당 팀장이 1~7일차까지 매일 카카오 채널이나 전화로 진행을 체크하고, 7일 뒤 <b>파트너샵</b> 또는 <b>미결</b>로 마무리합니다. 고객 카드의 '예비샵 지정'으로 여기에 들어와요.</p>

      <div className="seg seg-2 seg-top">
        <button type="button" aria-pressed={view === 'open'} onClick={() => setView('open')}>진행 중 {open.length}{dueCount ? ` · 체크 ${dueCount}` : ''}</button>
        <button type="button" aria-pressed={view === 'done'} onClick={() => setView('done')}>마무리 (파트너샵·미결) {done.length}</button>
      </div>

      {view === 'open' ? (
        <div className="list">
          {!open.length ? <Empty title="진행 중인 예비샵이 없어요">고객 카드에서 체험·위탁이 들어가면 '예비샵 지정'을 눌러 주세요.</Empty>
            : open.map((l) => <TrialCard key={l.id} l={l} ctx={ctx} today={today} can={canAct(l)} onSheet={setSheet} />)}
        </div>
      ) : (
        <div className="list">
          {!done.length ? <Empty title="아직 마무리한 예비샵이 없어요" />
            : done.map((l) => (
              <button type="button" key={l.id} className="xrow" onClick={() => ctx.openLead(l.id)}>
                <span className={`xthumb trial-${l.stage}`}>{l.stage === 'won' ? '파트너' : '미결'}</span>
                <span className="xmid">
                  <span className="xt">{l.name}{l.region && <small className="muted"> · {l.region}</small>}</span>
                  <span className="xs">{TRIAL_TYPE[l.trial?.type]?.n || '체험'} {l.trial?.start?.slice(5).replace('-', '.')} → {l.trial?.endAt?.slice(5).replace('-', '.')} · 체크 {Object.keys(l.trial?.checks || {}).length}/{TRIAL_DAYS}{l.leadId && ` · 팀장 ${ctx.nameOf(l.leadId)}`}</span>
                  {l.trial?.endNote && <span className="xs">{l.trial.endNote}</span>}
                </span>
              </button>
            ))}
        </div>
      )}

      {sheet?.kind === 'check' && <CheckSheet l={sheet.l} day={sheet.day} ctx={ctx} onClose={() => setSheet(null)} />}
      {(sheet?.kind === 'won' || sheet?.kind === 'undecided') && <EndSheet l={sheet.l} result={sheet.kind} ctx={ctx} onClose={() => setSheet(null)} />}
      {sheet?.kind === 'lead' && <LeadPickSheet l={sheet.l} ctx={ctx} onClose={() => setSheet(null)} />}
    </div>
  )
}

function TrialCard({ l, ctx, today, can, onSheet }) {
  const d = trialDay(l, today)
  const due = trialDue(l, today)
  const checks = l.trial?.checks || {}
  const over = d > TRIAL_DAYS
  const next = due[0]
  return (
    <div className="card trial-card">
      <div className="trial-h">
        <button type="button" className="link trial-name" onClick={() => ctx.openLead(l.id)}>{l.name}</button>
        <span className={`pill tone-${over ? 'amber' : 'violet'}`}>{TRIAL_TYPE[l.trial?.type]?.n || '체험'} · {over ? `${TRIAL_DAYS}일 끝` : `${Math.max(d, 1)}일차`}</span>
      </div>
      <p className="xs muted">{[l.region, l.person, l.phone && fmtPhone(l.phone)].filter(Boolean).join(' · ')}{l.trial?.start && ` · ${dayLabel(l.trial.start)} 시작`}</p>
      <div className="trial-days" role="list" aria-label="1~7일차 체크">
        {Array.from({ length: TRIAL_DAYS }, (_, i) => i + 1).map((n) => {
          const c = checks[n]
          const st = c ? 'done' : n < d ? 'miss' : n === d ? 'today' : 'later'
          return (
            <button type="button" role="listitem" key={n} className={`tday tday-${st}`} disabled={!can || n > d || !!c}
              onClick={() => onSheet({ kind: 'check', l, day: n })}
              title={c ? `${n}일차 · ${TRIAL_VIA_N[c.via] || ''}${c.note ? ` · ${c.note}` : ''}` : `${n}일차 (${dayLabel(addDays(l.trial?.start || today, n - 1))})`}>
              <b>{n}</b><small>{c ? (c.via === 'phone' ? '전화' : '카톡') : n === d ? '오늘' : ''}</small>
            </button>
          )
        })}
      </div>
      {Object.keys(checks).length > 0 && (() => { const last = Math.max(...Object.keys(checks).map(Number)); const c = checks[last]; return <p className="xs">최근 {last}일차 · {TRIAL_VIA_N[c.via]} · {c.note || '메모 없음'} ({ctx.nameOf(c.by)})</p> })()}
      <p className="xs muted">담당 팀장 · {l.leadId ? ctx.nameOf(l.leadId) : <b className="warn-t">미정</b>}{(ctx.isAdmin || ctx.me.role === 'lead') && <> <button type="button" className="link" onClick={() => onSheet({ kind: 'lead', l })}>바꾸기</button></>}</p>
      {can ? (
        <div className="btn-row">
          {next && !over && <button type="button" className="btn-primary" onClick={() => onSheet({ kind: 'check', l, day: next })}>{next === d ? '오늘' : `${next}일차`} 체크</button>}
          {l.phone && <a className="btn-ghost" href={`tel:${l.phone}`}>전화</a>}
          <a className="btn-ghost" href={KAKAO_CENTER_URL} target="_blank" rel="noopener noreferrer">카카오 채널</a>
          <button type="button" className="btn-ghost" onClick={() => onSheet({ kind: 'won', l })}>파트너샵으로</button>
          <button type="button" className="btn-ghost" onClick={() => onSheet({ kind: 'undecided', l })}>미결로</button>
        </div>
      ) : <p className="muted small">담당 팀장만 체크할 수 있어요.</p>}
    </div>
  )
}

/** 고객 카드에서: 예비샵 지정 (체험·위탁 시작, 팀장 지정) */
export function TrialStartSheet({ l, ctx, onClose }) {
  const [type, setType] = useState('trial')
  const [start, setStart] = useState(todayStr())
  const [leadId, setLeadId] = useState(l.leadId || (ctx.me.role === 'lead' ? ctx.user.id : ''))
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!leadId) return setErr('담당 팀장을 골라 주세요.')
    setBusy(true); setErr('')
    try {
      await act(ctx.user, l, { type: 'trial', text: `${TRIAL_TYPE[type].n} 시작 · ${dayLabel(start)} · 팀장 ${ctx.nameOf(leadId)}${memo.trim() ? ` · ${memo.trim()}` : ''}` },
        { stage: 'trial', leadId, trial: { type, start, checks: {}, memo: memo.trim().slice(0, 100) }, appt: null, nextCall: null })
      ctx.say('예비샵으로 옮겼어요 · 팀장에게 7일 체크가 시작돼요'); onClose()
    } catch { setErr('저장하지 못했어요. 다시 눌러 주세요.') } finally { setBusy(false) }
  }
  return (
    <Sheet title={`예비샵 지정 · ${l.name}`} onClose={onClose} busy={busy} onSubmit={submit}>
      <div className="field"><span>들어간 것</span>
        <div className="seg">{TRIAL_TYPES.map((t) => <button type="button" key={t.k} aria-pressed={type === t.k} onClick={() => setType(t.k)}>{t.n}</button>)}</div>
      </div>
      <label className="field"><span>시작일 (1일차)</span><input type="date" className="inp" value={start} onChange={(e) => setStart(e.target.value || todayStr())} /></label>
      <label className="field"><span>담당 팀장</span><PersonPick ctx={ctx} role="lead" value={leadId} onChange={setLeadId} /></label>
      {!ctx.people.some((m) => m.role === 'lead') && <p className="hint">아직 '팀장' 역할인 팀원이 없어요. 설정 → 팀원에서 역할을 '{ROLES.lead.short}'으로 바꿀 수 있어요.</p>}
      <label className="field"><span>메모</span><input className="inp" maxLength={100} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 미네랄 6병 위탁, 체험 키트 2세트" /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function CheckSheet({ l, day, ctx, onClose }) {
  const [via, setVia] = useState('kakao')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!note.trim()) return setErr('어떻게 진행되고 있는지 한 줄 적어 주세요.')
    setBusy(true); setErr('')
    try {
      await act(ctx.user, l, { type: 'trialcheck', text: `${day}일차 · ${TRIAL_VIA_N[via]} · ${note.trim()}` },
        { [`trial.checks.${day}`]: { at: new Date().toISOString(), by: ctx.user.id, via, note: note.trim().slice(0, 120) } })
      ctx.say(`${day}일차 체크했어요`); onClose()
    } catch { setErr('저장하지 못했어요. 다시 눌러 주세요.') } finally { setBusy(false) }
  }
  return (
    <Sheet title={`${l.name} · ${day}일차 체크`} onClose={onClose} busy={busy} onSubmit={submit}>
      <div className="field"><span>어떻게 소통했나요</span>
        <div className="seg">{TRIAL_VIA.map((v) => <button type="button" key={v.k} aria-pressed={via === v.k} onClick={() => setVia(v.k)}>{v.n}</button>)}</div>
      </div>
      <label className="field"><span>진행 상황</span><textarea className="inp" rows={3} maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 체험 손님 3명 반응 좋음, 재고 2병 남음" /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function EndSheet({ l, result, ctx, onClose }) {
  const won_ = result === 'won'
  const [amount, setAmount] = useState('')
  const [manager, setManager] = useState(l.managerId || '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const submit = async () => {
    if (!won_ && !note.trim()) return setErr('미결 이유를 한 줄 적어 주세요.')
    setBusy(true); setErr('')
    const today = todayStr(), amt = parseMoney(amount)
    try {
      await act(ctx.user, l, { type: 'trialend', status: result, text: `${won_ ? '파트너샵 전환' : '미결'}${note.trim() ? ` · ${note.trim()}` : ''}`, ...(won_ && amt ? { amount: amt } : {}) },
        won_
          ? { stage: 'won', 'trial.result': 'won', 'trial.endAt': today, 'trial.endNote': note.trim().slice(0, 100), managerId: manager || null, contract: { status: 'won', amount: amt, date: today } }
          : { stage: 'undecided', 'trial.result': 'undecided', 'trial.endAt': today, 'trial.endNote': note.trim().slice(0, 100) })
      ctx.say(won_ ? '파트너샵으로 옮겼어요' : '미결로 마무리했어요'); onClose()
    } catch { setErr('저장하지 못했어요. 다시 눌러 주세요.') } finally { setBusy(false) }
  }
  return (
    <Sheet title={`${l.name} · ${won_ ? '파트너샵으로 전환' : '미결로 마무리'}`} onClose={onClose} busy={busy} onSubmit={submit}>
      {won_ && <>
        <label className="field"><span>계약 금액 (선택)</span><div className="amount"><input className="num" inputMode="numeric" value={amount} onChange={moneyInput(setAmount)} placeholder="0" /><b>원</b></div></label>
        <label className="field"><span>파트너샵 관리 담당</span><PersonPick ctx={ctx} role="manager" value={manager} onChange={setManager} /></label>
      </>}
      <label className="field"><span>{won_ ? '메모' : '미결 이유'}</span><input className="inp" maxLength={100} value={note} onChange={(e) => setNote(e.target.value)} placeholder={won_ ? '예: 첫 발주 20병 확정' : '예: 원장님 결정 보류, 다음 달 다시 연락'} /></label>
      {amount && won_ && <p className="muted small">계약 {won(parseMoney(amount))}원으로 기록돼요.</p>}
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function LeadPickSheet({ l, ctx, onClose }) {
  const [leadId, setLeadId] = useState(l.leadId || '')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setBusy(true)
    try { await act(ctx.user, l, { type: 'assign', text: `예비샵 팀장 → ${ctx.nameOf(leadId) || '미정'}` }, { leadId: leadId || null }); ctx.say('담당 팀장을 바꿨어요'); onClose() }
    catch { ctx.say('바꾸지 못했어요') } finally { setBusy(false) }
  }
  return (
    <Sheet title={`${l.name} · 담당 팀장`} onClose={onClose} busy={busy} onSubmit={submit}>
      <label className="field"><span>담당 팀장</span><PersonPick ctx={ctx} role="lead" value={leadId} onChange={setLeadId} /></label>
    </Sheet>
  )
}
