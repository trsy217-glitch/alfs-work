import { useEffect, useRef, useState } from 'react'
import { act, callAgent, deleteLead, deleteLog, watchLogs, addLogComment, deleteLogComment, watchCustomerBrain, brainAsk, brainLearn, editLead } from '../store.js'
import { WEB3D, AISEC } from '../../shared/customerSheets.js'
import {
  AGENT, CALL_RESULTS, CALL_RESULT, CONTRACT, CONTRACT_STATUS, DUTIES, MEETING_NEXT, OWNER_OF_STAGE, OPEN_STAGES, ROLES, DEFAULT_REORDER_DAYS, salesOf,
} from '../../shared/constants.js'
import { nextReorder } from '../../shared/work.js'
import { addDays, fmtAgo, fmtPhone, fmtWhen, nowLocal, telHref, todayStr, won } from '../../shared/time.js'
import { Chips, Icon, PersonPick, Sheet, StagePill, moneyInput, parseMoney, useSave } from '../ui.jsx'
import { TrialStartSheet } from './Trial.jsx'
import { CALL_NEXT, CALL_RULE_TEXT, CHANCE, CHANCE_N, CONCERNS, CONCERNS_N, DECIDER, DECIDER_N, INTEREST, MEET_RULE_TEXT, MIN_CALL, REACTION, REJECT_WHY, TIMING, TIMING_N, WHO, callText, checkCall, checkMeet, consultSummary, meetText } from '../../shared/recordRules.js'
import { LeadForm, canDeleteLead } from './Leads.jsx'
import { bookingFields } from '../../shared/handoff.js'

/** 각자 맡은 영역만 기록·수정, 나머지는 보기만. 대표는 전부 */
export function areaOf(ctx, l) {
  const uid = ctx.user.id, role = ctx.me.role, admin = ctx.isAdmin
  const sales = salesOf(l)
  const tm = admin || l.tmId === uid || (!l.tmId && role === 'tm')
  const sl = admin || sales.includes(uid) || (!sales.length && role === 'sales')
  const mg = admin || l.managerId === uid || (!l.managerId && (role === 'manager' || sales.includes(uid)))
  const ld = admin || l.leadId === uid || (!l.leadId && role === 'lead')
  return { tm, sales: sl, manager: mg, lead: ld, edit: tm, del: canDeleteLead(ctx, l), any: tm || sl || mg || ld }
}

const LOG_LABEL = {
  create: '고객 등록', call: '통화', manage: '샵 관리', check: '완료 체크', book: '미팅 예약', ack: '예약 확인', meet: '미팅 결과', contract: '계약',
  note: '메모', assign: '담당 변경', stage: '단계 변경', order: '주문', prep: '다음 미팅 준비', tg: '텔레그램 메모', trial: '예비샵 지정', trialcheck: '예비샵 체크', trialend: '예비샵 마무리', comment: '댓글',
}

/** 고객 카드 맨 위 핵심 4가지 — 전화 · 주소 · 직전 미팅 3줄 요약 · 다음 일정 */
function lastMeeting(l, logs = []) {
  const meet = [...logs].reverse().find((g) => g.type === 'meet' && g.text)
  if (meet) {
    const all = String(meet.text).split('\n').map((s) => s.trim()).filter(Boolean)
    const pick = (k) => all.find((s) => s.startsWith(`■ ${k}`))
    let lines = ['고민·원하는 것', '제안·반응', '다음 할 일'].map(pick).filter(Boolean)
    if (!lines.length) lines = all.filter((s) => !s.startsWith('[')).slice(0, 3)
    if (!lines.length) lines = all.slice(0, 3)
    return { at: meet.at, lines: lines.slice(0, 3).map((s) => s.replace(/^■\s*[^:]+:\s*/, '').slice(0, 90)) }
  }
  const c = l.consult
  if (c?.at) {
    const lines = [c.need && `고민: ${c.need}`, c.concern && `걱정: ${c.concern}`, c.todo && `다음 할 일: ${c.todo}${c.due ? ` (${c.due.slice(5).replace('-', '/')}까지)` : ''}`].filter(Boolean)
    if (lines.length) return { at: c.at, lines: lines.slice(0, 3).map((s) => String(s).slice(0, 90)) }
  }
  const note = [...logs].reverse().find((g) => g.text && ['note', 'tg', 'call'].includes(g.type))
  if (note) return { at: note.at, lines: [String(note.text).split('\n')[0].slice(0, 90)] }
  return null
}
function nextSchedule(l) {
  if (OPEN_STAGES.includes(l.stage) && l.appt?.at) return { at: l.appt.at, label: `미팅 · ${l.appt.place || '매장 방문'}${l.apptAck ? '' : ' · 확인 전'}` }
  if (OPEN_STAGES.includes(l.stage) && l.nextCall) return { at: l.nextCall, label: '다음 통화' }
  if (l.nextManage) return { at: l.nextManage, label: '다음 관리' }
  if (l.stage === 'won' && l.partner?.nextReorder) return { at: `${l.partner.nextReorder}T10:00`, label: '재발주 예상' }
  return null
}
function KeyStrip({ l, logs, ctx }) {
  const meet = lastMeeting(l, logs)
  const next = nextSchedule(l)
  return (
    <section className="d-key" aria-label="핵심 정보">
      <div className="dk dk-phone">
        <span>전화</span>
        {l.phone ? <span className="dk-v"><a href={telHref(l.phone)} className="call-btn"><Icon k="phone" size={16} /> {fmtPhone(l.phone)}</a>
          <button type="button" className="link small" onClick={() => navigator.clipboard?.writeText(l.phone).then(() => ctx.say('번호를 복사했어요'), () => {})}>복사</button></span> : <b>—</b>}
      </div>
      <div className="dk dk-addr"><span>주소</span><b>{l.region || '—'}</b></div>
      <div className="dk dk-meet">
        <span>직전 미팅 {meet?.at && <small className="muted">{fmtAgo(meet.at)}</small>}</span>
        {meet ? <ul>{meet.lines.map((s, i) => <li key={i}>{s}</li>)}</ul> : <em className="muted small">아직 미팅 기록이 없어요</em>}
      </div>
      <div className="dk dk-next">
        <span>다음 일정</span>
        {next ? <><b>{fmtWhen(next.at)}</b><small className="muted">{next.label}</small></> : <em className="muted small">잡힌 일정 없음</em>}
      </div>
    </section>
  )
}

export default function LeadDetail({ lead: l, ctx, onClose }) {
  const [logs, setLogs] = useState([])
  const [sheet, setSheet] = useState(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const endRef = useRef(null)
  useEffect(() => watchLogs(l.id, setLogs), [l.id])
  const seen = useRef(-1)
  useEffect(() => {
    if (seen.current >= 0 && logs.length > seen.current) endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
    if (logs.length || seen.current >= 0) seen.current = logs.length
  }, [logs.length])
  useEffect(() => { const k = (e) => e.key === 'Escape' && !sheet && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [sheet, onClose])

  const uid = ctx.user.id
  const isOpen = OPEN_STAGES.includes(l.stage)
  const can = areaOf(ctx, l)
  const showSheet = (!['new', 'called'].includes(l.stage) || l.homeMeeting) || !!l.trial || l.stage === 'won'
  const needAck = isOpen && l.appt && !l.apptAck && salesOf(l).includes(uid)
  const [sureDel, setSureDel] = useState(false)
  const run = async (fn, msg) => { setBusy(true); try { await fn(); ctx.say(msg); return true } catch { ctx.say('저장하지 못했어요. 다시 눌러 주세요.'); return false } finally { setBusy(false) } }
  const close = () => setSheet(null)

  return (
    <div className="detail" role="dialog" aria-label={l.name}>
      <header className="d-top">
        <button type="button" className="back" onClick={onClose} aria-label="닫기">‹</button>
        <div className="d-title"><b>{l.name}</b><StagePill l={l} /></div>
        <div className="d-acts">
          {can.edit && <button type="button" className="link" onClick={() => setSheet('edit')}>수정</button>}
          {can.del && (
            <button type="button" className="link danger" onClick={async () => {
              if (!sureDel) { setSureDel(true); setTimeout(() => setSureDel(false), 4000); return }
              try { await deleteLead(l); onClose(); ctx.say('고객을 삭제했어요') } catch { ctx.say('삭제하지 못했어요') }
            }}>{sureDel ? '한 번 더 누르면 삭제' : '삭제'}</button>
          )}
          {!can.edit && !can.del && <span className="muted small">보기 전용</span>}
        </div>
      </header>

      <div className="d-body">
        <KeyStrip l={l} logs={logs} ctx={ctx} />
        <div className="d-cols">
          <div className="d-main">
            {needAck && (
              <button type="button" className="btn-primary ack" disabled={busy}
                onClick={() => run(async () => { await act(ctx.user, l, { type: 'ack', text: `${fmtWhen(l.appt.at)} 미팅 확인했습니다` }, { apptAck: true, ...(l.handoff?.createdAt ? { [`handoff.acks.${uid}`]: new Date().toISOString() } : {}) }); callAgent('notify', { kind: 'ack', leadId: l.id }) }, '예약을 확인했어요')}>
                {fmtWhen(l.appt.at)} 미팅 확인했어요
              </button>
            )}

            <h3 className="d-sec">기록하기</h3>
            <div className="actions">
              {isOpen && <Act on={can.tm} who="발굴 TM" onClick={() => setSheet('call')} t="통화 기록" s="결과·다음 통화" />}
              {isOpen && <Act on={can.tm || can.sales} who="발굴 TM·영업" onClick={() => setSheet('book')} t="미팅 예약" s="일시·영업 담당(2명까지) → 영업부 전달·알림·일정" />}
              {isOpen && <Act on={can.sales} who="영업" onClick={() => setSheet('meet')} t="미팅 결과" s={`${(l.meetings || 0) + 1}번째 미팅 · 다음 단계`} />}
              {['booked', 'met', 'nego', 'undecided', 'hold'].includes(l.stage) && <Act on={can.sales || can.lead} who="영업·팀장" onClick={() => setSheet('trial')} t="예비샵 지정" s="체험·위탁 시작 → 팀장 7일 체크" />}
              {l.stage === 'trial' && <Act on={can.lead} who="팀장" onClick={() => ctx.go('trial')} t="예비샵 체크" s="1~7일차 카카오·전화 → 파트너샵·미결" />}
              <Act on={can.sales} who="영업" onClick={() => setSheet('contract')} t="계약 상황" s="협의·완료 → 파트너샵" />
              {l.stage === 'won' && <Act on={can.manager || can.sales} who="샵관리·영업" onClick={() => setSheet('order')} t="주문 기록" s="재발주 예상일 자동 계산" />}
              <Act on={can.manager} who="샵관리" onClick={() => setSheet('manage')} t="관리 기록" s="방문·교육·다음 관리" />
            </div>
            {!can.any && <p className="muted small">이 고객은 보기만 할 수 있어요. 기록은 맡은 담당자가 남기고, 아래 '팀원에게 남길 말'로 의견을 전할 수 있어요.</p>}

            <details className="fold">
              <summary>고객 정보 · 담당 · 진행 상황 <small className="muted">{[l.person, l.category].filter(Boolean).join(' · ') || ''}</small></summary>
              <h3 className="d-sec">고객 정보</h3>
              <div className="info">
                <div className="info-row"><span>원장·담당자</span><b>{l.person || '—'}</b></div>
                <div className="info-row"><span>전화</span>
                  {l.phone ? <span className="phone"><a href={telHref(l.phone)} className="call-btn"><Icon k="phone" size={18} /> {fmtPhone(l.phone)}</a>
                    <button type="button" className="link small" onClick={() => navigator.clipboard?.writeText(l.phone).then(() => ctx.say('번호를 복사했어요'), () => {})}>복사</button></span> : <b>—</b>}
                </div>
                <div className="info-row"><span>지역·업종</span><b>{[l.region, l.category].filter(Boolean).join(' · ') || '—'}</b></div>
              </div>
              <h3 className="d-sec">담당</h3>
              <div className="duties">
                {DUTIES.map((d) => {
                  const ids = d.k === 'salesId' ? salesOf(l) : [l[d.k]].filter(Boolean)
                  const mine = ids.includes(uid)
                  return (
                    <div key={d.k} className={`${OWNER_OF_STAGE[l.stage] === d.k ? 'now' : ''} ${mine ? 'is-me' : ''}`}>
                      <span>{d.n}{OWNER_OF_STAGE[l.stage] === d.k && <em>지금</em>}{mine && <em className="me-tag">나</em>}</span>
                      <b>{ids.length ? ids.map((id) => ctx.nameOf(id)).join(' · ') : <span className="muted">미정</span>}</b>
                    </div>
                  )
                })}
              </div>
              <h3 className="d-sec">진행 상황</h3>
              <div className="status">
                {isOpen ? (
                  <div className={l.appt ? (l.apptAck ? '' : 'hot') : 'off'}>
                    <span>미팅 예약</span><b>{l.appt?.at ? fmtWhen(l.appt.at) : '없음'}</b>
                    {l.appt?.place && <small>{l.appt.place}</small>}
                    {l.appt && <small>{l.apptAck ? '영업 확인 완료' : '영업 미확인'}</small>}
                  </div>
                ) : l.stage === 'won' ? (
                  <div className="hot-green"><span>다음 재발주 예상</span><b>{l.partner?.nextReorder ? fmtWhen(l.partner.nextReorder) : '—'}</b><small>주기 {l.partner?.cycleDays || DEFAULT_REORDER_DAYS}일 · 주문 {l.orders || 0}회</small></div>
                ) : null}
                <div><span>미팅 횟수</span><b>{l.meetings || 0}회</b><small>통화 {l.calls || 0}회</small></div>
                <div className={l.contract ? '' : 'off'}><span>계약</span><b>{l.contract ? CONTRACT[l.contract.status]?.n : '—'}</b>{l.contract?.amount ? <small>{won(l.contract.amount)}원</small> : null}</div>
                {isOpen && <div className={l.nextCall ? '' : 'off'}><span>다음 통화</span><b>{l.nextCall ? fmtWhen(l.nextCall) : '—'}</b></div>}
                <div className={l.nextManage ? '' : 'off'}><span>다음 관리</span><b>{l.nextManage ? fmtWhen(l.nextManage) : '—'}</b><small>관리 {l.manages || 0}회</small></div>
              </div>
            </details>

            {l.consult?.at && <details className="fold"><summary>상담 요약 <small className="muted">{fmtAgo(l.consult.at)} · 가능성 {CHANCE_N[l.consult.chance] || '—'}</small></summary><ConsultCard c={l.consult} /></details>}
            <details className="fold"><summary>🧠 AI 학습 프로필 <small className="muted">기록에서 배운 요약</small></summary><BrainCard l={l} ctx={ctx} /></details>
            {showSheet && <details className="fold"><summary>📋 고객 시트 항목 <small className="muted">홈미팅 · 예비샵 · 파트너샵 관리 항목</small></summary><SheetFields l={l} ctx={ctx} /></details>}
            {(isOpen || l.stage === 'won') && (
              <details className="fold"><summary>다음 미팅 준비 <small className="muted">{l.appt?.at ? fmtWhen(l.appt.at) : '기록에서 정리'}</small></summary>
                <MeetingPrep l={l} logs={logs} ctx={ctx} canMake={can.sales || can.tm} />
              </details>
            )}
          </div>

          <div className="d-side">
            <h3 className="h3">기록과 대화</h3>
            <div className="timeline">
              {logs.length === 0 && <p className="muted small">아직 기록이 없어요.</p>}
              {logs.map((g) => <LogItem key={g.id} g={g} l={l} ctx={ctx} mine={g.by === uid} onDelete={(ctx.isAdmin || (g.by === uid && !g.agent)) && g.type !== 'create' ? async () => { try { await deleteLog(l, g); ctx.say('기록을 지웠어요') } catch { ctx.say('지우지 못했어요') } } : null} />)}
              <div ref={endRef} />
            </div>
          </div>
        </div>
      </div>

      <form className="composer" onSubmit={async (e) => {
        e.preventDefault(); const v = note.trim(); if (!v) return
        if (await run(() => act(ctx.user, l, { type: 'note', text: v }), '남겼어요')) setNote('')
      }}>
        <textarea id="note" className="inp" rows={note.length > 60 || note.includes('\n') ? 5 : 1} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2500} placeholder="메모·고객 이야기·팀원에게 남길 말" aria-label="메모 남기기" />
        <div className="composer-r">
          {note.length > 0 && <small className="muted">{note.length}/2500</small>}
          <button className="btn-send" disabled={busy || !note.trim()}>보내기</button>
        </div>
      </form>

      {sheet === 'call' && <CallSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'book' && <BookSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'meet' && <MeetSheet l={l} ctx={ctx} onClose={close} onWon={() => setSheet('contract-won')} />}
      {sheet === 'contract' && <ContractSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'trial' && <TrialStartSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'contract-won' && <ContractSheet l={l} ctx={ctx} onClose={close} initial="won" />}
      {sheet === 'manage' && <ManageSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'order' && <OrderSheet l={l} ctx={ctx} onClose={close} />}
      {sheet === 'edit' && <LeadForm ctx={ctx} lead={l} onClose={close} onSaved={() => { close(); ctx.say('고쳤어요') }} onDeleted={() => { close(); onClose(); ctx.say('삭제했어요') }} />}
    </div>
  )
}

function Act({ on, who, onClick, t, s }) {
  return on ? <button type="button" onClick={onClick}><b>{t}</b><small>{s}</small></button>
    : <button type="button" className="is-ro" disabled title={`${who} 담당 영역이에요`}><b>{t}</b><small>{who} 담당 · 보기만</small></button>
}

/* ── 다음 미팅 준비 (영업지원 에이전트) ── */
export function MeetingPrep({ l, logs, ctx, compact, canMake = true }) {
  const [busy, setBusy] = useState(false)
  const [local, setLocal] = useState(null)
  const prep = l.prep?.text ? l.prep : local
  const make = async () => {
    setBusy(true)
    const r = await callAgent('prep', { leadId: l.id })
    setBusy(false)
    if (r.offline || r.error) {
      if (logs) setLocal({ text: prepFallback(l, logs), at: new Date().toISOString(), local: true })
      ctx.say(r.offline ? '에이전트 연결 전이라 기록에서 바로 정리했어요' : r.error)
    } else ctx.say('다음 미팅 준비 메모를 만들었어요')
  }
  if (compact) {
    return (
      <button type="button" className="prep prep-compact" onClick={() => ctx.openLead(l.id)}>
        <span className="prep-h"><b>{l.name}</b><span className="muted"> · {fmtWhen(l.appt.at)}{l.appt.place ? ` · ${l.appt.place}` : ''}</span></span>
        {prep ? <span className="prep-t">{prep.text.split('\n').filter(Boolean).slice(0, 3).join('\n')}</span>
          : <span className="muted small">아직 준비 메모가 없어요. 눌러서 열고 '준비 메모 만들기'를 눌러 주세요.</span>}
      </button>
    )
  }
  return (
    <section className="prep">
      <div className="prep-h"><Icon k="spark" /><b>{l.stage === 'won' ? '다음 방문 준비' : `다음 미팅 준비${l.appt?.at ? ` · ${fmtWhen(l.appt.at)}` : ''}`}</b>
        <span className="grow" />
        {canMake && <button type="button" className="btn-mini" disabled={busy} onClick={make}>{busy ? '정리하는 중…' : prep ? '다시 만들기' : '준비 메모 만들기'}</button>}
      </div>
      {prep ? (
        <>
          <div className="prep-t">{prep.text}</div>
          <p className="muted small">{prep.local ? '지난 기록에서 바로 정리 (AI 연결 전)' : `영업지원 에이전트 · ${fmtAgo(prep.at)}`}</p>
        </>
      ) : <p className="muted small">지난 통화·미팅 기록을 읽고 '지난번 이야기 · 다음 미팅에서 할 이야기 · 준비할 것'을 정리해 드려요. 미팅 결과를 저장하면 자동으로 만들어져요.</p>}
    </section>
  )
}
function prepFallback(l, logs) {
  const meets = logs.filter((g) => g.type === 'meet' || g.type === 'call' || g.type === 'note' || g.type === 'tg').slice(-3)
  const lines = ['지난번 이야기']
  meets.forEach((g) => lines.push(`- ${g.at.slice(5, 10).replace('-', '.')} ${LOG_LABEL[g.type]}: ${(g.text || '').slice(0, 80) || '(내용 없음)'}`))
  if (!meets.length) lines.push('- 아직 남긴 기록이 없어요')
  lines.push('', '준비할 것', '- 오륜미네랄 시음용 샘플과 컵', '- 제품 소개 자료 (원료·제조사 유디아미네랄·먹는 법)', `- 미팅 ${(l.meetings || 0) + 1}번째: 지난번 질문에 대한 답 정리`)
  return lines.join('\n')
}

function LogItem({ g, l, ctx, mine, onDelete }) {
  const [sure, setSure] = useState(false)
  const [replying, setReplying] = useState(false)
  const comments = g.comments || []
  const agent = g.agent && AGENT[g.agent]
  const role = agent ? null : ctx.roleOf(g.by)
  let head = LOG_LABEL[g.type] || '기록'
  let detail = ''
  if (g.type === 'call') { head = `통화 · ${CALL_RESULT[g.result]?.n || ''}`; if (g.nextCall) detail = `다음 통화 ${fmtWhen(g.nextCall)}` }
  if (g.type === 'book') detail = [fmtWhen(g.apptAt), g.place, g.salesId && `영업 ${[g.salesId, g.salesId2].filter(Boolean).map((id) => ctx.nameOf(id)).join('·')}`].filter(Boolean).join(' · ')
  if (g.type === 'manage') detail = g.nextManage ? `다음 관리 ${fmtWhen(g.nextManage)}` : ''
  if (g.type === 'check') head = `✓ ${g.text || '완료'}`
  if (g.type === 'meet') { head = `${g.count || ''}번째 미팅 결과`; detail = g.nextLabel ? `다음: ${g.nextLabel}${g.apptAt ? ` (${fmtWhen(g.apptAt)})` : ''}` : '' }
  if (g.type === 'contract') { head = `계약 · ${CONTRACT[g.status]?.n || ''}`; detail = [g.amount ? `${won(g.amount)}원` : '', g.date].filter(Boolean).join(' · ') }
  if (g.type === 'order') detail = [g.qty ? `${g.qty}병` : '', g.amount ? `${won(g.amount)}원` : '', g.nextReorder && `다음 예상 ${fmtWhen(g.nextReorder)}`].filter(Boolean).join(' · ')
  if (g.type === 'assign') detail = (g.changes || []).map((c) => `${c.n} ${c.id ? ctx.nameOf(c.id) : '미정'}`).join(' · ')
  const isNote = g.type === 'note'
  return (
    <div className={`log ${isNote ? 'log-note' : `log-${g.type}`} ${mine ? 'mine' : ''} ${agent ? 'log-agent' : ''}`}>
      <div className="log-h"><b>{agent ? `${agent.n} 에이전트` : ctx.nameOf(g.by)}</b>{role && <span className={`role role-${role}`}>{ROLES[role]?.short}</span>}{g.via === 'telegram' && <span className="via">텔레그램</span>}<span className="muted">{fmtAgo(g.at)}</span>
        {onDelete && <button type="button" className="log-del" onClick={() => { if (!sure) { setSure(true); setTimeout(() => setSure(false), 4000); return } onDelete() }}>{sure ? '한 번 더' : '삭제'}</button>}</div>
      {!isNote && g.type !== 'check' && <div className="log-type">{head}</div>}
      {g.type === 'check' && <div className="log-type">{head}</div>}
      {detail && <div className="log-d">{detail}</div>}
      {g.text && g.type !== 'check' && <div className="log-t">{g.text}</div>}
      {g.type !== 'create' && (
        <div className="log-cmts">
          {comments.map((c) => (
            <div key={c.id} className="log-cmt">
              <span className="xs"><b>{ctx.nameOf(c.by)}</b> · {fmtAgo(c.at)}
                {(ctx.isAdmin || c.by === ctx.user.id) && <button type="button" className="log-del" onClick={async () => { try { await deleteLogComment(l, g, c.id); ctx.say('댓글을 지웠어요') } catch { ctx.say('지우지 못했어요') } }}>삭제</button>}
              </span>
              <span className="log-cmt-t">{c.text}</span>
            </div>
          ))}
          {replying
            ? <CommentBox onCancel={() => setReplying(false)} onSend={async (t) => { await addLogComment(ctx.user, l, g, t); setReplying(false); ctx.say('댓글을 남겼어요') }} />
            : <button type="button" className="log-reply" onClick={() => setReplying(true)}>{comments.length ? `댓글 ${comments.length} · 덧붙이기` : '댓글 달기'}</button>}
        </div>
      )}
    </div>
  )
}

function CommentBox({ onSend, onCancel }) {
  const [t, setT] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const send = async () => {
    if (!t.trim()) return
    setBusy(true); setErr('')
    try { await onSend(t.trim()) } catch { setErr('남기지 못했어요. Firestore 규칙이 게시됐는지 확인해 주세요.') } finally { setBusy(false) }
  }
  return (
    <div className="cmt-box">
      <textarea className="inp" rows={2} maxLength={1000} autoFocus value={t} onChange={(e) => setT(e.target.value)} placeholder="덧붙일 내용 · 예: 오후에 원장님이 카톡으로 샘플 2병 더 요청" onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send() }} />
      <div className="cmt-actions">
        <button type="button" className="link" onClick={onCancel}>취소</button>
        <button type="button" className="btn-primary btn-sm" disabled={busy || !t.trim()} onClick={send}>{busy ? '남기는 중…' : '댓글 남기기'}</button>
      </div>
      {err && <p className="err">{err}</p>}
    </div>
  )
}

/* ── 입력 시트 ── */
function CallSheet({ l, ctx, onClose }) {
  const [result, setResult] = useState('talked')
  const [next, setNext] = useState('')
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [interest, setInterest] = useState('')
  const [nextAction, setNextAction] = useState('')
  const [why, setWhy] = useState('')
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  const needNext = result === 'callback' || result === 'noanswer' || (result === 'talked' && nextAction === 'recall')
  const spoke = result === 'talked' || result === 'callback'
  const rec = { result, who: spoke ? who : '', interest: result === 'talked' ? interest : '', nextAction: result === 'talked' ? nextAction : '', why: result === 'reject' ? why : '', text, nextCall: next }
  const { warns } = checkCall(rec)
  return (
    <Sheet title="통화 기록" onClose={onClose} busy={busy} onSubmit={() => {
      const { errors } = checkCall(rec)
      if (errors.length) return setErr(errors.join(' '))
      if (needNext && !next) return setErr('다시 걸 날짜·시간을 정해 주세요.')
      const patch = { nextCall: needNext ? next : null }
      if (l.stage === 'new') patch.stage = 'called'
      if (result === 'reject') patch.stage = 'lost'
      const extra = { who: rec.who, interest: rec.interest, nextAction: rec.nextAction, why: rec.why }
      save(() => act(ctx.user, l, { type: 'call', result, nextCall: needNext ? next : null, ...extra, text: callText(rec) }, patch, { calls: 1 }), '통화를 기록했어요')
    }}>
      <p className="rule-line">{CALL_RULE_TEXT}</p>
      <div className="field"><span>통화 결과</span><Chips items={CALL_RESULTS} value={result} onChange={setResult} /></div>
      {spoke && <div className="field"><span>① 누구와 통화했나요</span><Chips items={WHO} value={who} onChange={setWho} /></div>}
      {result === 'talked' && <div className="field"><span>② 관심도</span><Chips items={INTEREST} value={interest} onChange={setInterest} /></div>}
      {result === 'reject' && <div className="field"><span>관심 없는 이유</span><Chips items={REJECT_WHY} value={why} onChange={setWhy} /></div>}
      <label className="field"><span>③ 핵심 내용 {spoke ? `(${MIN_CALL}자 이상)` : '(선택)'}</span><textarea className="inp memo" rows={6} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="관심 있어 한 점, 물어본 것, 걱정하는 점, 매장 상황" /></label>
      {result === 'talked' && <div className="field"><span>④ 다음 행동</span><Chips items={CALL_NEXT} value={nextAction} onChange={setNextAction} /></div>}
      {needNext && <label className="field"><span>다시 걸 때</span><input type="datetime-local" className="inp" value={next} min={nowLocal()} onChange={(e) => setNext(e.target.value)} /></label>}
      {result === 'reject' && <p className="hint">'관심 없음'을 저장하면 이 고객은 무산 단계로 옮겨져요.</p>}
      {result === 'talked' && nextAction === 'book' && <p className="hint">저장 후 '미팅 예약'을 눌러 영업에게 넘겨 주세요.</p>}
      {warns.map((w) => <p key={w} className="hint warn-hint">{w}</p>)}
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

export function BookSheet({ l, ctx, onClose }) {
  const [at, setAt] = useState(l.appt?.at || '')
  const [place, setPlace] = useState(l.appt?.place || '매장 방문')
  const [sales, setSales] = useState(l.salesId || (ctx.me.role === 'sales' ? ctx.user.id : ''))
  const [sales2, setSales2] = useState(l.salesId2 || '')
  const [text, setText] = useState('')
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  return (
    <Sheet title="미팅 예약" onClose={onClose} busy={busy} onSubmit={() => {
      if (!at) return setErr('미팅 날짜·시간을 정해 주세요.')
      if (!sales) return setErr('대면 미팅할 영업 담당을 골라 주세요.')
      if (sales2 && sales2 === sales) return setErr('영업 1과 영업 2를 다른 사람으로 골라 주세요.')
      const team = [sales, sales2].filter(Boolean)
      const names = team.filter((id) => id !== ctx.user.id).map((id) => ctx.nameOf(id)).join('·')
      // 고객 카드든 업무일지든 같은 값 — 미팅 일정 + 영업부 전달 보드 + 일정 캘린더에 한 번에
      const { patch, selfOnly } = bookingFields({ l, user: ctx.user, me: ctx.me, at, place, salesId: sales, salesId2: sales2 || null, text, date: todayStr() })
      save(async () => {
        await act(ctx.user, l, { type: 'book', apptAt: at, place: place.trim(), salesId: sales, salesId2: sales2 || null, text: text.trim() }, patch)
        if (!selfOnly) callAgent('notify', { kind: 'booking', leadId: l.id })
      }, selfOnly ? '미팅을 예약했어요' : `미팅을 예약했어요. ${names}님에게 알림을 보내고 영업부 전달에 올렸어요`)
    }}>
      <label className="field"><span>미팅 일시</span><input type="datetime-local" className="inp" value={at} onChange={(e) => setAt(e.target.value)} /></label>
      <label className="field"><span>장소</span><input className="inp" value={place} maxLength={60} onChange={(e) => setPlace(e.target.value)} /></label>
      <div className="row2">
        <label className="field"><span>대면 미팅 담당 (영업 1)</span><PersonPick id="pickSales" ctx={ctx} role="sales" value={sales} onChange={setSales} /></label>
        <label className="field"><span>함께 갈 영업 (영업 2, 선택)</span><PersonPick id="pickSales2" ctx={ctx} role="sales" value={sales2} onChange={setSales2} /></label>
      </div>
      <label className="field"><span>영업에게 전할 말</span><textarea className="inp memo" rows={7} value={text} maxLength={2500} onChange={(e) => setText(e.target.value)} placeholder="원장님 관심사, 통화에서 나온 이야기" /></label>
      <p className="hint">저장하면 고객 카드·일정 탭 캘린더·영업부 전달 보드에 한 번에 올라가고, 영업 담당(2명이면 두 사람 모두)의 앱 '오늘'과 텔레그램으로 바로 알림이 가요. 미팅 날 아침 브리핑에는 준비 메모가 함께 가요.</p>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function MeetSheet({ l, ctx, onClose, onWon }) {
  const prev = l.consult || {}
  const [next, setNext] = useState('booked')
  const [again, setAgain] = useState('')
  const [who, setWho] = useState(prev.who || [])
  const [decider, setDecider] = useState(prev.decider || '')
  const [situation, setSituation] = useState('')
  const [need, setNeed] = useState('')
  const [text, setText] = useState('')
  const [reaction, setReaction] = useState('')
  const [concerns, setConcerns] = useState([])
  const [concern, setConcern] = useState('')
  const [budget, setBudget] = useState('')
  const [timing, setTiming] = useState(prev.timing || '')
  const [chance, setChance] = useState('')
  const [todo, setTodo] = useState('')
  const [due, setDue] = useState('')
  const [why, setWhy] = useState('')
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  const count = (l.meetings || 0) + 1
  const first = count === 1
  const closing = next === 'hold' || next === 'lost'
  const rec = { who, decider, situation, need, text, reaction, concerns, concern, budget, timing, chance, todo: closing ? '' : todo, due: closing ? '' : due, why: closing ? why : '', next, apptAt: again }
  const { warns } = checkMeet(rec)
  const tog = (set) => (k) => set((a) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k]))
  return (
    <Sheet title={first ? '첫 상담기록 (1번째 미팅)' : `${count}번째 미팅 상담기록`} onClose={onClose} busy={busy} onSubmit={() => {
      const { errors } = checkMeet(rec)
      if (errors.length) return setErr(errors.join(' '))
      if (next === 'booked' && !again) return setErr('다음 미팅 일시를 정해 주세요.')
      const label = MEETING_NEXT.find((o) => o.k === next).n
      const withAppt = (next === 'booked' || next === 'met') && again
      const team = salesOf(l)
      const patch = withAppt
        ? { stage: next, appt: { at: again, place: l.appt?.place || '', reminded: false }, apptAck: team.length <= 1 && (team[0] === ctx.user.id || !team.length), prep: null }
        : next === 'met' ? { stage: 'met', appt: null, apptAck: false, prep: null }
          : next === 'won' ? { appt: null, apptAck: false, prep: null }
            : { stage: next, appt: null, apptAck: false, prep: null, ...(next === 'nego' && !l.contract ? { contract: { status: 'nego', amount: 0, date: '' } } : {}) }
      if (!l.salesId) patch.salesId = ctx.user.id
      const summary = consultSummary(rec, new Date().toISOString())
      patch.consult = summary
      // 기한이 있는 다음 할 일은 '샵 관리·후속' 일정으로 (계약 전이면 다음 통화로) 브리핑에 올라감
      // 이미 잡혀 있는 앞으로의 일정은 덮어쓰지 않음 (비어 있거나 지난 날짜일 때만 채움)
      if (!closing && due && !withAppt) {
        const key = next === 'won' ? 'nextManage' : 'nextCall'
        const cur = l[key]
        if (!cur || cur.slice(0, 10) < todayStr()) patch[key] = `${due}T10:00`
      }
      save(async () => {
        await act(ctx.user, l, { type: 'meet', count, next, nextLabel: label, apptAt: withAppt ? again : null, consult: summary, text: meetText(rec) }, patch, { meetings: 1 })
        callAgent('after-meeting', { leadId: l.id })
        if (next === 'won') setTimeout(() => onWon?.(), 0)
      }, next === 'won' ? '상담기록을 남겼어요. 계약 내용을 적어 주세요' : withAppt ? '저장했어요. 다음 미팅 준비 메모를 만들게요' : '상담기록을 남겼어요')
    }}>
      <p className="rule-line">{MEET_RULE_TEXT}</p>

      <fieldset className="cform"><legend>1 · 상담 개요</legend>
        <div className="field"><span>만난 사람 *</span>
          <div className="chips-wrap">{WHO.map((o) => <button type="button" key={o.k} className="chip" aria-pressed={who.includes(o.k)} onClick={() => tog(setWho)(o.k)}>{o.n}</button>)}</div>
        </div>
        <div className="field"><span>결정권자 *</span><Chips items={DECIDER} value={decider} onChange={setDecider} /></div>
      </fieldset>

      {first && (
        <fieldset className="cform"><legend>2 · 매장 현황 <small>(선택)</small></legend>
          <textarea className="inp memo" rows={2} maxLength={300} value={situation} onChange={(e) => setSituation(e.target.value)} placeholder="주 고객층, 지금 파는 제품·음료, 하루 손님 수, 진열 공간" />
        </fieldset>
      )}

      <fieldset className="cform"><legend>{first ? 3 : 2} · 고객 고민·원하는 것 *</legend>
        <textarea className="inp memo" rows={2} maxLength={400} value={need} onChange={(e) => setNeed(e.target.value)} placeholder="원장님이 한 말 그대로. 예: '재방문 손님한테 팔 게 마땅치 않다'" />
      </fieldset>

      <fieldset className="cform"><legend>{first ? 4 : 3} · 제안한 내용 · 고객 반응 *</legend>
        <Chips items={REACTION} value={reaction} onChange={setReaction} />
        <textarea className="inp memo" rows={5} maxLength={6000} value={text} onChange={(e) => setText(e.target.value)} placeholder="무엇을 보여주고 제안했는지, 원장님이 어디에 관심을 보였는지" />
      </fieldset>

      <fieldset className="cform"><legend>{first ? 5 : 4} · 걱정·반대 의견 <small>(있으면)</small></legend>
        <div className="chips-wrap">{CONCERNS.map((o) => <button type="button" key={o.k} className="chip" aria-pressed={concerns.includes(o.k)} onClick={() => tog(setConcerns)(o.k)}>{o.n}</button>)}</div>
        <input className="inp" maxLength={200} value={concern} onChange={(e) => setConcern(e.target.value)} placeholder="자세히: 예) 한 병 가격이 회원가보다 높다고 느낌" />
      </fieldset>

      <fieldset className="cform"><legend>{first ? 6 : 5} · 구매 조건 · 계약 가능성</legend>
        <input className="inp" maxLength={60} value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="첫 발주 규모 감 (선택) — 예: 체험 6병 후 20병" />
        <div className="field"><span>결정 시점</span><Chips items={TIMING} value={timing} onChange={setTiming} /></div>
        <div className="field"><span>계약 가능성 *</span><Chips items={CHANCE} value={chance} onChange={setChance} /></div>
      </fieldset>

      <fieldset className="cform"><legend>{first ? 7 : 6} · 합의 · 다음 단계 *</legend>
        <Chips items={MEETING_NEXT} value={next} onChange={setNext} />
        {(next === 'booked' || next === 'met') && <label className="field"><span>다음 미팅 일시{next === 'met' ? ' (정해졌으면)' : ''}</span><input type="datetime-local" className="inp" value={again} onChange={(e) => setAgain(e.target.value)} /></label>}
        {closing
          ? <textarea className="inp memo" rows={2} maxLength={500} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={`${next === 'hold' ? '보류' : '무산'} 이유 — 예: 연말까지 결정 보류`} />
          : <div className="row2">
              <label className="field"><span>합의한 다음 할 일</span><input className="inp" maxLength={120} value={todo} onChange={(e) => setTodo(e.target.value)} placeholder="예: 견적서·체험 키트 보내기" /></label>
              <label className="field"><span>기한</span><input type="date" className="inp" value={due} onChange={(e) => setDue(e.target.value)} /></label>
            </div>}
        {next === 'won' && <p className="hint">저장하면 바로 '계약 상황' 창이 열려요. 계약 완료로 저장하면 파트너샵으로 옮겨져요.</p>}
      </fieldset>

      {warns.map((w) => <p key={w} className="hint warn-hint">{w}</p>)}
      <p className="hint">저장하면 고객 카드 맨 위에 '상담 요약'이 남고, 영업지원 에이전트가 다음 미팅에서 할 이야기와 준비할 것을 정리해 둡니다.</p>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

/** 고객 시트 항목 — 홈미팅 · 예비샵(들어간 수량·비용) · 파트너샵 관리(web3d · AI 비서). 새 칸만 채움 */
function SheetFields({ l, ctx }) {
  const showSales = !['new', 'called'].includes(l.stage) || l.homeMeeting
  const showTrial = !!l.trial
  const showPartner = l.stage === 'won'
  const [f, setF] = useState(() => ({ home: !!l.homeMeeting, qty: l.trial?.qty ?? '', cost: l.trial?.cost ?? '', costMemo: l.trial?.costMemo || '', web3d: l.partner?.web3d || 'none', aiSec: l.partner?.aiSec || 'none', aiUse: l.partner?.aiUse || '', note: l.partner?.note || '' }))
  const [busy, setBusy] = useState(false)
  if (!showSales && !showTrial && !showPartner) return null
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const num = (v) => (v === '' ? null : Math.max(0, Number(v) || 0))
  const save = async () => {
    const patch = {}
    if (showSales) patch.homeMeeting = f.home
    if (showTrial) Object.assign(patch, { 'trial.qty': num(f.qty), 'trial.cost': num(f.cost), 'trial.costMemo': f.costMemo.trim().slice(0, 120) })
    if (showPartner) Object.assign(patch, { 'partner.web3d': f.web3d, 'partner.aiSec': f.aiSec, 'partner.aiUse': f.aiUse.trim().slice(0, 120), 'partner.note': f.note.trim().slice(0, 200), 'partner.checkedAt': new Date().toISOString() })
    setBusy(true)
    try { await editLead(l, patch); ctx.say('고객 시트 항목을 저장했어요') } catch { ctx.say('저장하지 못했어요. 다시 눌러 주세요') } finally { setBusy(false) }
  }
  return (
    <section className="card sf-card">
      <div className="consult-h"><b>📋 고객 시트 항목</b><button type="button" className="link small" onClick={() => ctx.go('sheets')}>고객 시트 보기</button></div>
      {showSales && <label className="switch"><input type="checkbox" checked={f.home} onChange={set('home')} /><span>홈미팅 했어요</span></label>}
      {showTrial && (
        <div className="sf-row">
          <label className="field"><span>예비샵에 들어간 수량 (병)</span><input className="inp" type="number" min="0" inputMode="numeric" value={f.qty} onChange={set('qty')} placeholder="예: 6" /></label>
          <label className="field"><span>비용 (원)</span><input className="inp" type="number" min="0" inputMode="numeric" value={f.cost} onChange={set('cost')} placeholder="예: 30000" /></label>
          <label className="field sf-wide"><span>비용 내역</span><input className="inp" maxLength={120} value={f.costMemo} onChange={set('costMemo')} placeholder="예: 시음 컵 100개 · 택배비" /></label>
        </div>
      )}
      {showPartner && (
        <div className="sf-row">
          <label className="field"><span>web3d</span><select className="inp" value={f.web3d} onChange={set('web3d')}>{WEB3D.map((o) => <option key={o.k} value={o.k}>{o.n}</option>)}</select></label>
          <label className="field"><span>AI 비서 세팅</span><select className="inp" value={f.aiSec} onChange={set('aiSec')}>{AISEC.map((o) => <option key={o.k} value={o.k}>{o.n}</option>)}</select></label>
          <label className="field sf-wide"><span>AI 비서 사용 관리</span><input className="inp" maxLength={120} value={f.aiUse} onChange={set('aiUse')} placeholder="예: 원장님 하루 3~4회 질문 · 제품 안내 위주" /></label>
          <label className="field sf-wide"><span>관리 메모</span><input className="inp" maxLength={200} value={f.note} onChange={set('note')} placeholder="예: 1월 POP 교체 예정" /></label>
        </div>
      )}
      <div className="row-end"><button type="button" className="btn-primary sm" disabled={busy} onClick={save}>{busy ? '저장 중…' : '저장'}</button></div>
    </section>
  )
}

/** 알파 Brain 이 이 고객에 대해 학습한 프로필 + 이 고객에 대해 묻기 (읽기 전용) */
function BrainCard({ l, ctx }) {
  const [p, setP] = useState(null)
  const [q, setQ] = useState('')
  const [ans, setAns] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => watchCustomerBrain(l.id, setP), [l.id])
  const ask = async (e) => { e.preventDefault(); if (!q.trim()) return; setBusy(true); setAns(await brainAsk(q.trim(), l.id)); setBusy(false) }
  const learn = async () => { setBusy(true); const r = await brainLearn(l.id); setBusy(false); ctx.say(r.offline ? r.reason : r.error ? r.error : '다시 학습했어요') }
  return (
    <section className="card brain-card">
      <div className="consult-h"><b>🧠 AI 학습 프로필</b><span className="muted small">{p ? `기록 ${p.facts}건 학습 · ${fmtAgo(p.updatedAt)}` : '아직 학습 전 · 기록이 쌓이면 30분 안에 학습해요'}</span></div>
      {p && <>
        <p className="brain-sum">{p.summary}</p>
        {p.traits?.length > 0 && <div className="chips-wrap">{p.traits.map((t) => <span key={t} className="chip">{t}</span>)}</div>}
        <dl className="kv">
          {p.needs && <><dt>원하는 것</dt><dd>{p.needs}</dd></>}
          {p.concerns && <><dt>걱정</dt><dd>{p.concerns}</dd></>}
          {p.buying && <><dt>구매 패턴</dt><dd>{p.buying}</dd></>}
          {p.next && <><dt>다음 행동</dt><dd><b>{p.next}</b></dd></>}
          {p.risk && <><dt>놓칠 위험</dt><dd>{p.risk}</dd></>}
        </dl>
      </>}
      <form className="brain-mini" onSubmit={ask}>
        <input className="inp" value={q} maxLength={300} onChange={(e) => setQ(e.target.value)} placeholder="이 고객에 대해 알파에게 묻기 — 예: 지난번 가격 이야기 어떻게 됐지?" />
        <button className="btn-ghost sm" disabled={busy}>{busy ? '…' : '묻기'}</button>
      </form>
      {ans && (ans.offline || ans.error ? <p className="hint warn-hint">{ans.reason || ans.error}</p> : <div className="brain-ans"><pre>{ans.answer}</pre>{ans.sources?.length > 0 && <p className="muted small">근거 {ans.sources.map((x) => `[${x.n}] ${x.text.slice(0, 40)}`).join(' · ')}</p>}</div>)}
      <button type="button" className="link small" disabled={busy} onClick={learn}>지금 다시 학습</button>
    </section>
  )
}

/** 고객 카드 위쪽 — 가장 최근 상담기록 요약 */
function ConsultCard({ c }) {
  if (!c?.at) return null
  const row = (k, v) => (v ? <><dt>{k}</dt><dd>{v}</dd></> : null)
  return (
    <section className="card consult-card">
      <div className="consult-h"><b>상담 요약</b><span className="muted small">{fmtAgo(c.at)} · 가능성 <b className={`chance-${c.chance}`}>{CHANCE_N[c.chance] || '—'}</b></span></div>
      <dl className="kv">
        {row('결정권자', DECIDER_N[c.decider])}
        {row('고민', c.need)}
        {row('걱정', [(c.concerns || []).map((k) => CONCERNS_N[k]).join(', '), c.concern].filter(Boolean).join(' — '))}
        {row('조건', [c.budget, c.timing && `결정 ${TIMING_N[c.timing]}`].filter(Boolean).join(' · '))}
        {row('다음 할 일', c.todo && `${c.todo}${c.due ? ` (${c.due.slice(5).replace('-', '/')}까지)` : ''}`)}
      </dl>
    </section>
  )
}

function ContractSheet({ l, ctx, onClose, initial }) {
  const [status, setStatus] = useState(initial || l.contract?.status || 'nego')
  const [amount, setAmount] = useState(l.contract?.amount ? Number(l.contract.amount).toLocaleString('ko-KR') : '')
  const [date, setDate] = useState(l.contract?.date || todayStr())
  const [text, setText] = useState('')
  const [manager, setManager] = useState(l.managerId || '')
  const [cycle, setCycle] = useState(String(l.partner?.cycleDays || DEFAULT_REORDER_DAYS))
  const [firstCare, setFirstCare] = useState(l.nextManage || '')
  const { busy, err, save } = useSave(ctx, onClose)
  return (
    <Sheet title="계약 상황" onClose={onClose} busy={busy} onSubmit={() => {
      const amt = parseMoney(amount)
      const d = status === 'won' ? (date || todayStr()) : date
      const extra = status === 'won' ? {
        managerId: manager || null, nextManage: firstCare || null,
        partner: { since: d, cycleDays: Number(cycle) || DEFAULT_REORDER_DAYS, lastOrderAt: l.partner?.lastOrderAt || d, nextReorder: nextReorder({ since: d, lastOrderAt: l.partner?.lastOrderAt || d, cycleDays: Number(cycle) || DEFAULT_REORDER_DAYS }) },
      } : {}
      save(() => act(ctx.user, l, { type: 'contract', status, amount: amt, date: d, text: text.trim(), ...(status === 'won' ? { managerId: manager || null } : {}) },
        { contract: { status, amount: amt, date: d }, stage: status, ...extra, ...(status !== 'nego' ? { appt: null, nextCall: null } : {}) }), status === 'won' ? '계약 완료! 파트너샵으로 옮겼어요' : '계약 상황을 남겼어요')
    }}>
      <div className="field"><span>상태</span><Chips items={CONTRACT_STATUS} value={status} onChange={setStatus} /></div>
      <div className="row2">
        <label className="field"><span>첫 주문 금액 (선택)</span><input className="inp" inputMode="numeric" value={amount} placeholder="0" onChange={moneyInput(setAmount)} /></label>
        <label className="field"><span>계약일</span><input type="date" className="inp" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      </div>
      {status === 'won' && (
        <>
          <div className="row2">
            <label className="field"><span>파트너샵 관리 담당</span><PersonPick id="pickManager" ctx={ctx} role="manager" value={manager} onChange={setManager} /></label>
            <label className="field"><span>재발주 주기 (일)</span><input className="inp" inputMode="numeric" value={cycle} onChange={(e) => setCycle(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>
          </div>
          <label className="field"><span>첫 관리 방문</span><input type="datetime-local" className="inp" value={firstCare} onChange={(e) => setFirstCare(e.target.value)} /></label>
          <p className="hint">계약 완료로 저장하면 '예비샵'에서 '파트너샵'으로 바뀌고, 샵관리 에이전트가 재발주 때를 챙깁니다.</p>
        </>
      )}
      <label className="field"><span>내용</span><textarea className="inp memo" rows={7} value={text} maxLength={2500} onChange={(e) => setText(e.target.value)} /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

function ManageSheet({ l, ctx, onClose }) {
  const [text, setText] = useState('')
  const [next, setNext] = useState('')
  const [manager, setManager] = useState(l.managerId || (ctx.me.role === 'manager' ? ctx.user.id : ''))
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  return (
    <Sheet title="관리 기록" onClose={onClose} busy={busy} onSubmit={() => {
      if (!text.trim()) return setErr('관리한 내용을 적어 주세요.')
      save(() => act(ctx.user, l, { type: 'manage', nextManage: next || null, text: text.trim() }, { nextManage: next || null, managerId: manager || null }, { manages: 1 }), '관리 기록을 남겼어요')
    }}>
      <label className="field"><span>관리 내용</span><textarea className="inp memo" rows={10} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="방문·교육·진열 점검·판매 상황" /></label>
      <div className="row2">
        <label className="field"><span>다음 관리 일정</span><input type="datetime-local" className="inp" value={next} onChange={(e) => setNext(e.target.value)} /></label>
        <label className="field"><span>관리 담당</span><PersonPick id="pickManager2" ctx={ctx} role="manager" value={manager} onChange={setManager} /></label>
      </div>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

export function OrderSheet({ l, ctx, onClose }) {
  const [qty, setQty] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayStr())
  const [text, setText] = useState('')
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  const cycle = l.partner?.cycleDays || DEFAULT_REORDER_DAYS
  const nr = addDays(date || todayStr(), cycle)
  return (
    <Sheet title={`${l.name} 주문 기록`} onClose={onClose} busy={busy} onSubmit={() => {
      if (!qty) return setErr('몇 병 주문했는지 적어 주세요.')
      save(() => act(ctx.user, l, { type: 'order', qty: Number(qty), amount: parseMoney(amount), date, nextReorder: nr, text: text.trim() },
        { 'partner.lastOrderAt': date, 'partner.nextReorder': nr, 'partner.cycleDays': cycle }, { orders: 1 }), `주문을 기록했어요. 다음 재발주 예상 ${fmtWhen(nr)}`)
    }}>
      <div className="row2">
        <label className="field"><span>수량 (병)</span><input className="inp" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
        <label className="field"><span>금액 (선택)</span><input className="inp" inputMode="numeric" value={amount} placeholder="0" onChange={moneyInput(setAmount)} /></label>
      </div>
      <label className="field"><span>주문일</span><input type="date" className="inp" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <p className="hint">다음 재발주 예상일: {fmtWhen(nr)} (주기 {cycle}일). 3일 전부터 샵관리 담당의 아침 브리핑에 올라가요.</p>
      <label className="field"><span>메모</span><textarea className="inp memo" rows={3} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} /></label>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}
