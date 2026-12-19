import { useMemo, useState } from 'react'
import { createLead, editLead, act, deleteLead } from '../store.js'
import { BookSheet } from './LeadDetail.jsx'
import LeadImport from './LeadImport.jsx'
import HandoffBoard from './Handoff.jsx'
import { REJECT_WHY, REJECT_WHY_N } from '../../shared/recordRules.js'
import { CATEGORIES, CONTRACT, DUTIES, OPEN_STAGES, OWNER_OF_STAGE, STAGES, STAGE, salesOf } from '../../shared/constants.js'
import { fmtWhen, nowLocal } from '../../shared/time.js'
import { Chips, Empty, Icon, PersonPick, Sheet, StagePill, useSave } from '../ui.jsx'

/* 고객 — 예비샵(진행 중)과 파트너샵을 목록·단계별 보드로 */
const GROUPS = { scout: ['new', 'called'], sales: ['booked', 'met', 'nego'] }
// 목록 칩에서 뺀 단계 (발굴·통화 중은 하나로 묶음, 무산은 '전체'에서만 보임)
const HIDE_CHIPS = ['new', 'called', 'won', 'lost']
// 고객발굴(TM) 탭: 통화 대기 · 미팅(넘긴 고객) · 보류 · 거절
const SCOUT_TABS = [
  { k: 'todo', n: '통화 대기', st: ['new', 'called'] },
  { k: 'meet', n: '미팅', st: ['booked', 'met', 'nego', 'trial', 'won', 'undecided'] },
  { k: 'hold', n: '보류', st: ['hold'] },
  { k: 'lost', n: '거절', st: ['lost'] },
  { k: 'all', n: '전체', st: null },
]

export default function Leads({ ctx, preset }) {
  const leads = ctx.data.leads
  const [q, setQ] = useState('')
  const [stage, setStage] = useState(preset || 'all')
  const [mine, setMine] = useState(false)
  const [view, setView] = useState(() => (preset === 'scout' ? 'list' : window.innerWidth >= 900 ? 'board' : 'list'))
  const [tabK, setTabK] = useState('todo')
  const [quick, setQuick] = useState(null)   // { kind: 'book'|'hold'|'lost', l }
  const [importing, setImporting] = useState(false)
  const scout = preset === 'scout'
  const uid = ctx.user.id
  const counts = useMemo(() => { const c = { all: leads.length, open: 0, scout: 0, sales: 0 }; leads.forEach((l) => { c[l.stage] = (c[l.stage] || 0) + 1; if (OPEN_STAGES.includes(l.stage)) c.open++; if (GROUPS.scout.includes(l.stage)) c.scout++; if (GROUPS.sales.includes(l.stage)) c.sales++ }); return c }, [leads])
  const match = (l) => {
    if (mine && !salesOf(l).includes(uid) && l.tmId !== uid && l.managerId !== uid) return false
    if (q) { const s = `${l.name} ${l.person} ${l.phone} ${l.region} ${l.category}`.toLowerCase(); if (!s.includes(q.toLowerCase().trim())) return false }
    return true
  }
  const inTab = (l, t) => !t.st || t.st.includes(l.stage)
  const st = SCOUT_TABS.find((t) => t.k === tabK)
  const shown = leads.filter((l) => match(l) && (scout ? inTab(l, st) : GROUPS[stage] ? GROUPS[stage].includes(l.stage) : stage === 'open' ? OPEN_STAGES.includes(l.stage) : stage === 'all' || l.stage === stage))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">고객</h1>
        <div className="seg seg-sm">
          <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}>목록</button>
          <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>표 편집</button>
          {!scout && <button type="button" aria-pressed={view === 'board'} onClick={() => setView('board')}>단계별 보드</button>}
        </div>
        {scout && <button type="button" className="btn-ghost sm" onClick={() => setImporting(true)}>📄 엑셀 명단 올리기</button>}
      </div>
      <div className="search"><input id="q" className="inp" value={q} onChange={(e) => setQ(e.target.value)} placeholder="매장·이름·전화번호·지역 검색" aria-label="고객 검색" /></div>
      {preset === 'sales' && <HandoffBoard ctx={ctx} compact />}
      {scout && view !== 'board' && (
        <div className="lt-tabs" role="tablist" aria-label="고객발굴 분류">
          {SCOUT_TABS.map((t) => <button type="button" role="tab" key={t.k} aria-selected={tabK === t.k} className={`lt-${t.k}`} onClick={() => setTabK(t.k)}>{t.n} <small>{leads.filter((l) => match(l) && inTab(l, t)).length}</small></button>)}
        </div>
      )}
      {!scout && view !== 'board' && (
        <Chips scroll value={stage} onChange={setStage}
          items={[{ k: 'all', n: '전체', c: counts.all }, ...(preset === 'sales' ? [{ k: 'sales', n: '미팅·계약 협의', c: counts.sales }] : [{ k: 'scout', n: '발굴·통화 중', c: counts.scout }]), { k: 'won', n: '파트너샵', c: counts.won || 0 },
            ...STAGES.filter((s) => !HIDE_CHIPS.includes(s.k)).map((s) => ({ k: s.k, n: s.n, c: counts[s.k] || 0 }))]} />
      )}
      <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> 내가 담당인 고객만</label>

      {view === 'table' ? <LeadTable ctx={ctx} leads={shown} /> : view === 'list' ? (
        <div className="list lead-list">
          {shown.length ? shown.map((l) => (scout ? <QuickCard key={l.id} l={l} ctx={ctx} onQuick={(kind) => setQuick({ kind, l })} /> : <LeadCard key={l.id} l={l} ctx={ctx} />))
            : <Empty title={leads.length ? '조건에 맞는 고객이 없어요' : '아직 등록한 고객이 없어요'}>{leads.length ? '검색어나 단계를 바꿔 보세요.' : "오른쪽 아래 '고객 등록'으로 첫 고객을 넣어 보세요. 텔레그램에 통화 메모를 보내도 발굴 에이전트가 카드로 만들어 줘요."}</Empty>}
        </div>
      ) : (
        <div className="board" role="list">
          {(GROUPS[preset] || [...OPEN_STAGES, 'won']).map((k) => {
            const col = leads.filter((l) => l.stage === k && match(l)).sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
            return (
              <section className="col" key={k} role="listitem" aria-label={STAGE[k].n}>
                <h3><span className={`dot tone-${STAGE[k].tone}`} />{STAGE[k].n}<span className="count">{col.length}</span></h3>
                <div className="col-list">{col.length ? col.map((l) => <LeadCard key={l.id} l={l} ctx={ctx} small />) : <p className="muted small center">없음</p>}</div>
              </section>
            )
          })}
        </div>
      )}
      <button type="button" className="fab" onClick={() => ctx.addLead()}><Icon k="plus" size={20} /> 고객 등록</button>
      {importing && <LeadImport ctx={ctx} onClose={() => setImporting(false)} />}
      {quick?.kind === 'book' && <BookSheet l={quick.l} ctx={ctx} onClose={() => setQuick(null)} />}
      {(quick?.kind === 'hold' || quick?.kind === 'lost') && <HoldLostSheet kind={quick.kind} l={quick.l} ctx={ctx} onClose={() => setQuick(null)} />}
    </div>
  )
}

/** 고객발굴 카드 + 바로 버튼 (미팅 · 보류 · 거절 / 다시 통화로) */
function QuickCard({ l, ctx, onQuick }) {
  const open = ['new', 'called'].includes(l.stage)
  const back = ['hold', 'lost'].includes(l.stage)
  const [busy, setBusy] = useState(false)
  const reopen = async () => { setBusy(true); try { await act(ctx.user, l, { type: 'note', text: '다시 통화 대기로' }, { stage: 'called', ...(l.holdUntil ? { holdUntil: null } : {}) }); ctx.say(`${l.name} · 통화 대기로 옮겼어요`) } finally { setBusy(false) } }
  return (
    <div className="qcard">
      <LeadCard l={l} ctx={ctx} />
      {(open || back) && (
        <div className="qbar">
          {open && <>
            <button type="button" className="q-meet" onClick={() => onQuick('book')}>미팅</button>
            <button type="button" className="q-hold" onClick={() => onQuick('hold')}>보류</button>
            <button type="button" className="q-lost" onClick={() => onQuick('lost')}>거절</button>
          </>}
          {back && <><button type="button" className="q-meet" onClick={() => onQuick('book')}>미팅</button><button type="button" disabled={busy} onClick={reopen}>다시 통화 대기로</button></>}
        </div>
      )}
    </div>
  )
}

/** 보류(다시 연락할 때) · 거절(이유) — 기록이 남고 단계가 바뀜 */
function HoldLostSheet({ kind, l, ctx, onClose }) {
  const [why, setWhy] = useState('')
  const [memo, setMemo] = useState('')
  const [again, setAgain] = useState('')
  const { busy, err, setErr, save } = useSave(ctx, onClose)
  const lost = kind === 'lost'
  return (
    <Sheet title={`${l.name} · ${lost ? '거절' : '보류'}`} onClose={onClose} busy={busy} submitLabel={lost ? '거절로 옮기기' : '보류로 옮기기'} onSubmit={() => {
      if (lost && !why) return setErr('거절 이유를 골라 주세요.')
      if (!lost && !memo.trim()) return setErr('보류 이유를 적어 주세요.')
      const text = lost ? `거절 · ${REJECT_WHY_N[why]}${memo.trim() ? ` — ${memo.trim()}` : ''}` : `보류 · ${memo.trim()}${again ? ` (다시 연락 ${again.slice(5, 10).replace('-', '/')})` : ''}`
      save(() => act(ctx.user, l, { type: 'note', text, ...(lost ? { result: 'reject', why } : {}) }, lost ? { stage: 'lost' } : { stage: 'hold', holdUntil: again || null }), lost ? '거절로 옮겼어요' : '보류로 옮겼어요')
    }}>
      {lost && <div className="field"><span>거절 이유</span><Chips items={REJECT_WHY} value={why} onChange={setWhy} /></div>}
      <label className="field"><span>{lost ? '메모 (선택)' : '보류 이유'}</span><textarea className="inp memo" rows={3} maxLength={500} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={lost ? '예: 다른 미네랄 제품 쓰는 중' : '예: 원장님 해외 출장 — 1월 중순 이후'} /></label>
      {!lost && <label className="field"><span>다시 연락할 때 (선택)</span><input type="datetime-local" className="inp" min={nowLocal()} value={again} onChange={(e) => setAgain(e.target.value)} /></label>}
      <p className="hint">{lost ? "'거절' 탭으로 옮겨지고, 고객 시트의 TM 명단에 거절로 표시돼요. 나중에 '다시 통화 대기로' 되돌릴 수 있어요." : "'보류' 탭으로 옮겨지고, 다시 연락할 때를 정하면 그날 할 일에 올라와요."}</p>
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}

/** 표 편집 — 칸을 고치고 다른 칸으로 가면 바로 저장 */
function LeadTable({ ctx, leads }) {
  const F = [['name', '매장명', 40], ['person', '원장·담당자', 20], ['phone', '연락처', 20], ['category', '업종', 20], ['region', '지역', 40]]
  const [saving, setSaving] = useState('')
  const put = async (l, k, v) => {
    const val = v.trim()
    if (val === (l[k] || '') || (k === 'name' && !val)) return
    setSaving(`${l.id}${k}`)
    try { await editLead(l, { [k]: val }) } catch { ctx.say('저장하지 못했어요') } finally { setSaving('') }
  }
  if (!leads.length) return <Empty title="고객이 없어요">위의 탭이나 검색을 바꿔 보세요.</Empty>
  return (
    <div className="cs-wrap lt-wrap">
      <datalist id="lt-cats">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
      <table className="cs-table imp-table">
        <thead><tr><th className="n">#</th>{F.map(([k, n]) => <th key={k}>{n}</th>)}<th>단계</th><th>담당 TM</th><th /></tr></thead>
        <tbody>
          {leads.map((l, i) => (
            <tr key={l.id}>
              <td className="n">{i + 1}</td>
              {F.map(([k, n, max]) => (
                <td key={k} data-l={n} className={saving === `${l.id}${k}` ? 'lt-saving' : ''}>
                  <input className="imp-cell" defaultValue={l[k] || ''} maxLength={max} list={k === 'category' ? 'lt-cats' : undefined} aria-label={`${l.name} ${n}`}
                    onBlur={(e) => put(l, k, e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
                </td>
              ))}
              <td><StagePill l={l} /></td>
              <td className="small lt-tm">TM {ctx.nameOf(l.tmId) || '—'}</td>
              <td><button type="button" className="link small" onClick={() => ctx.openLead(l.id)}>열기</button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TONE_VAR = { gray: 'var(--gray)', blue: 'var(--b)', violet: 'var(--v)', teal: 'var(--t)', amber: 'var(--a)', green: 'var(--g)', red: 'var(--r)' }

export function LeadCard({ l, ctx, small }) {
  const when = l.appt?.at && OPEN_STAGES.includes(l.stage) ? `미팅 ${fmtWhen(l.appt.at)}${l.appt.place ? ` · ${l.appt.place}` : ''}`
    : l.nextCall && OPEN_STAGES.includes(l.stage) ? `통화 ${fmtWhen(l.nextCall)}`
      : l.stage === 'won' && l.partner?.nextReorder ? `재발주 예상 ${fmtWhen(l.partner.nextReorder)}`
        : l.nextManage ? `관리 ${fmtWhen(l.nextManage)}` : ''
  const k = OWNER_OF_STAGE[l.stage]
  const d = DUTIES.find((x) => x.k === k)
  const who = k === 'salesId' ? salesOf(l).map((id) => ctx.nameOf(id)).join('·') : l[k] && ctx.nameOf(l[k])
  return (
    <button type="button" className={`card lead-card ${small ? 'card-sm' : ''}`} style={{ '--sc': TONE_VAR[STAGE[l.stage]?.tone] || 'var(--line)' }} onClick={() => ctx.openLead(l.id)}>
      <span className="card-h"><b>{l.name}</b>{!small && <StagePill l={l} />}</span>
      <span className="card-s">{[l.category, l.region, l.person].filter(Boolean).join(' · ') || '정보 미입력'}</span>
      {when && <span className="card-when">{when}{l.appt && !l.apptAck && OPEN_STAGES.includes(l.stage) && <em className="unack">미확인</em>}</span>}
      <span className="card-f">
        {d ? (who ? <>지금 {d.n} <b>{who}</b></> : <span className="muted">{d.n} 미정</span>) : <span className="muted">진행 멈춤</span>}
        {' · '}통화 {l.calls || 0} · 미팅 {l.meetings || 0}회{l.contract?.status && l.stage !== 'won' ? ` · ${CONTRACT[l.contract.status]?.n}` : ''}
      </span>
      {!small && l.lastText && <span className="card-last">{l.lastText}</span>}
    </button>
  )
}

const DUTY_KEYS = [DUTIES[0], { k: 'salesId', role: 'sales', n: '영업 1' }, { k: 'salesId2', role: 'sales', n: '영업 2 (선택)' }, DUTIES[2]]
/** 고객 삭제: 대표, 또는 그 고객을 맡은 발굴 TM */
export const canDeleteLead = (ctx, l) => ctx.isAdmin || (!!l.tmId && l.tmId === ctx.user.id)

export function LeadForm({ ctx, lead, preset = {}, onClose, onSaved, onDeleted }) {
  const [f, setF] = useState({
    name: lead?.name || preset.name || '', person: lead?.person || preset.person || '', phone: lead?.phone || preset.phone || '', region: lead?.region || preset.region || '', category: lead?.category || preset.category || '', memo: preset.memo || '',
    tmId: lead ? lead.tmId || '' : (['tm', 'admin'].includes(ctx.me.role) ? ctx.user.id : ''), salesId: lead?.salesId || preset.salesId || (!lead && ['sales', 'lead'].includes(ctx.me.role) ? ctx.user.id : ''), salesId2: lead?.salesId2 || '', managerId: lead?.managerId || '',
    start: preset.start || (['sales', 'lead'].includes(ctx.me.role) ? 'met' : 'new'),
  })
  const [sure, setSure] = useState(false)
  const { busy, err, setErr, save } = useSave(ctx)
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const submit = () => {
    if (!f.name.trim()) return setErr('매장 이름을 적어 주세요.')
    if (!f.phone.trim()) return setErr('전화번호를 적어 주세요.')
    const dup = !lead && ctx.data.leads.find((l) => l.phone && l.phone.replace(/\D/g, '') === f.phone.replace(/\D/g, ''))
    if (dup && !sure) { setSure(true); return setErr(`같은 번호의 고객 '${dup.name}'이 이미 있어요. 그래도 등록하려면 한 번 더 누르세요.`) }
    if (f.salesId2 && f.salesId2 === f.salesId) return setErr('영업 1과 영업 2를 다른 사람으로 골라 주세요.')
    if (!lead && f.start === 'met' && !f.salesId && !f.salesId2) return setErr('이미 만난 고객은 영업 담당을 골라 주세요.')
    const data = { name: f.name.trim(), person: f.person.trim(), phone: f.phone.trim(), region: f.region.trim(), category: f.category }
    const duty = Object.fromEntries(DUTY_KEYS.map((d) => [d.k, f[d.k] || null]))
    if (!duty.salesId && duty.salesId2) { duty.salesId = duty.salesId2; duty.salesId2 = null }
    return save(async () => {
      if (lead) {
        const changes = DUTY_KEYS.filter((d) => (duty[d.k] || null) !== (lead[d.k] || null)).map((d) => ({ n: d.n, id: duty[d.k] || null }))
        if (changes.length) await act(ctx.user, lead, { type: 'assign', changes, text: '' }, { ...data, ...duty, ...(changes.some((c) => c.n.startsWith('영업')) ? { apptAck: false } : {}) })
        else await editLead(lead, data)
        onSaved()
      } else {
        onSaved(await createLead(ctx.user, { ...data, ...duty, memo: f.memo.trim(), ...(f.start === 'met' ? { stage: 'met' } : {}) }))
      }
    })
  }
  return (
    <Sheet title={lead ? '고객 정보 수정' : '고객 등록'} onClose={onClose} busy={busy} onSubmit={submit} submitLabel={lead ? '저장' : '등록'}>
      <label className="field"><span>매장 이름</span><input className="inp" value={f.name} maxLength={40} onChange={set('name')} /></label>
      <div className="row2">
        <label className="field"><span>원장·담당자</span><input className="inp" value={f.person} maxLength={20} onChange={set('person')} /></label>
        <label className="field"><span>전화번호</span><input className="inp" type="tel" inputMode="tel" value={f.phone} maxLength={20} onChange={(e) => { setSure(false); set('phone')(e) }} /></label>
      </div>
      <label className="field"><span>지역</span><input className="inp" value={f.region} maxLength={40} onChange={set('region')} placeholder="예: 마포구 망원동" /></label>
      <div className="field"><span>업종</span><Chips items={CATEGORIES.map((c) => ({ k: c, n: c }))} value={f.category} onChange={(v) => setF((s) => ({ ...s, category: v }))} /></div>
      <div className="field"><span>역할별 담당 (나중에 정해도 돼요)</span>
        <div className="duty-picks">
          {DUTY_KEYS.map((d) => (
            <label key={d.k}><span>{d.n}</span><PersonPick id={`duty-${d.k}`} ctx={ctx} role={d.role} value={f[d.k]} onChange={(v) => setF((s) => ({ ...s, [d.k]: v }))} /></label>
          ))}
          <p className="muted small">영업은 고객 한 곳에 2명까지 정할 수 있어요. 두 사람 모두 미팅 알림을 받고, 미팅 결과·계약을 기록할 수 있어요.</p>
        </div>
      </div>
      {!lead && <div className="field"><span>어디서부터 시작할까요</span><Chips items={[{ k: 'new', n: '발굴 명단 (TM이 통화)' }, { k: 'met', n: '이미 만난 고객 (영업 미팅부터)' }]} value={f.start} onChange={(v) => setF((s) => ({ ...s, start: v, ...(v === 'met' && !s.salesId && ['sales', 'lead', 'admin'].includes(ctx.me.role) ? { salesId: ctx.user.id } : {}) }))} /></div>}
      {!lead && f.start === 'met' && !f.salesId && <p className="hint warn-hint">영업 담당을 골라 주세요 — 그 사람의 '업체 미팅'에 바로 올라가요.</p>}
      {!lead && <label className="field"><span>메모 (어떻게 찾은 매장인지, 첫 통화 내용 등)</span><textarea className="inp memo" rows={6} value={f.memo} maxLength={1500} onChange={set('memo')} /></label>}
      {err && <p className="err">{err}</p>}
      {lead && canDeleteLead(ctx, lead) && (
        <button type="button" className="link danger" onClick={async () => { if (sure !== 'del') return setSure('del'); try { await deleteLead(lead); onDeleted() } catch { setErr('삭제하지 못했어요.') } }}>
          {sure === 'del' ? '한 번 더 누르면 이 고객이 삭제돼요' : '이 고객 삭제'}
        </button>
      )}
    </Sheet>
  )
}
