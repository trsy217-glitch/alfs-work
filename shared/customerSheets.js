// 고객 리스트 — 시트 3개 (앱 '고객 시트' 화면 · 구글 시트 · CSV 가 같은 표를 씀)
//   ① TM 명단        TM 이 만든 명단 · 콜 결과(미팅 약속 · 부재 · 거절 …)
//   ② 영업·예비샵     이 명단으로 1~5차 미팅 관리 + 위탁판매(예비샵): 들어간 수량 · 비용 · 홈미팅 · 계약 → 파트너샵
//   ③ 파트너샵        계약된 샵 관리: 재고(출고) · 재발주 · web3d · AI 비서 세팅·사용
// 원본: 고객 카드(leads) + 기록(activity) + 미네랄 재고(stock, leadId 연결). 기존 자료는 읽기만 합니다.
import { STAGE, TRIAL_TYPE, CONTRACT, trialDay, TRIAL_DAYS } from './constants.js'
import { CALL_RESULT } from './constants.js'
import { salesTeam } from './handoff.js'

export const WEB3D = [{ k: 'none', n: '미설치' }, { k: 'setup', n: '세팅 중' }, { k: 'live', n: '운영 중' }]
export const AISEC = [{ k: 'none', n: '미세팅' }, { k: 'setup', n: '세팅 완료' }, { k: 'using', n: '사용 중' }, { k: 'idle', n: '사용 안 함' }]
const N = (list) => Object.fromEntries(list.map((o) => [o.k, o.n]))
export const WEB3D_N = N(WEB3D), AISEC_N = N(AISEC)

export const SHEETS = [
  { k: 'tm', n: '① TM 명단', tab: '1. TM 명단', old: 'TM명단', head: ['등록일', '매장명', '원장·담당자', '연락처', '업종', '지역', '담당 TM', '통화 수', '최근 통화', '최근 콜 결과', '미팅 약속', '부재', '거절', '현재 단계', '메모', '최근 기록일', '보류·거절 사유', '다시 연락', '영업부 전달 (미팅)', '전달 확인'] },
  { k: 'sales', n: '② 영업·예비샵', tab: '2. 영업·미팅·예비샵', old: '영업_미팅_예비샵', head: ['매장명', '업종', '담당 영업', '단계', '미팅 수', '1차 미팅', '2차 미팅', '3차 미팅', '4차 미팅', '5차 미팅', '홈미팅', '예비샵', '들어간 수량(병)', '예비샵 시작', '진행 일차', '비용(원)', '비용 내역', '계약', '계약 금액(원)', '계약일', '파트너샵', '다음 미팅', '영업부 전달 확인', '최근 진행 (기록)', '최근 기록일'] },
  { k: 'partner', n: '③ 파트너샵', tab: '3. 파트너샵', old: '파트너샵', head: ['매장명', '업종', '연락처', '계약일', '담당 매니저', '출고 누계(병)', '최근 출고', '다음 재발주', 'web3d', 'AI 비서 세팅', 'AI 비서 사용', '마지막 관리', '관리 메모'] },
]

const d10 = (s) => String(s || '').slice(0, 10)
const md = (s) => (s ? `${Number(String(s).slice(5, 7))}/${Number(String(s).slice(8, 10))}` : '')
const short = (t, n = 40) => String(t || '').replace(/^\[[^\]]*\]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, n)

export function customerSheets({ leads = [], activity = [], stock = [], members = [] }, today = '') {
  const name = (id) => members.find((m) => m.id === id)?.name || ''
  const team = salesTeam(members)
  const dt = (at) => (at ? `${md(at)} ${String(at).slice(11, 16)}`.trim() : '')
  // 영업부 전달: 미팅 일정 · 확인한 사람 (예: 김현수 ✔ · 이자원 ☐)
  const ho = (l) => (l.handoff?.createdAt ? [`${dt(l.handoff.at)} · ${l.handoff.byName || name(l.handoff.by)}`, team.map((m) => `${m.name} ${l.handoff.acks?.[m.id] ? '✔' : '☐'}`).join(' · ')] : ['', ''])
  // 보류·거절 사유: 그 단계일 때 마지막 '보류 · …' / '거절 · …' 기록
  const why = (l, acts) => (['hold', 'lost'].includes(l.stage) ? short((acts.slice().reverse().find((a) => /^(보류|거절)\s*·/.test(String(a.text || ''))) || {}).text, 60) : '')
  const byLead = {}
  for (const a of activity) (byLead[a.leadId] ||= []).push(a)
  for (const k in byLead) byLead[k].sort((a, b) => String(a.at).localeCompare(String(b.at)))
  const outs = {}
  for (const s of stock) if (s.kind === 'out' && s.leadId) (outs[s.leadId] ||= []).push(s)

  const sorted = leads.slice().sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))

  // ① TM 명단 — 모든 고객 (명단은 TM 에서 시작)
  const tm = sorted.map((l) => {
    const acts = byLead[l.id] || []
    const calls = acts.filter((a) => a.type === 'call')
    const last = calls[calls.length - 1]
    const booked = acts.find((a) => a.type === 'book') || (l.appt?.at ? { apptAt: l.appt.at } : null)
    const met = ['booked', 'met', 'nego', 'trial', 'won', 'undecided'].includes(l.stage)
    const rejected = acts.some((c) => c.result === 'reject') || (l.stage === 'lost' && !l.meetings)
    return [d10(l.createdAt), l.name, l.person || '', l.phone || '', l.category || '', l.region || '', name(l.tmId), l.calls || calls.length,
      d10(last?.at), last ? CALL_RESULT[last.result]?.n || short(last.text, 20) : '', met ? `O${booked?.apptAt ? ` ${md(booked.apptAt)}` : ''}` : '',
      calls.filter((c) => c.result === 'noanswer').length || '', rejected ? 'O' : '', STAGE[l.stage]?.n || '', short(l.lastText, 60),
      d10(l.updatedAt), why(l, acts), l.stage === 'hold' ? dt(l.holdUntil) : d10(l.nextCall) ? dt(l.nextCall) : '', ...ho(l)]
  })

  // ② 영업·예비샵 — 미팅이 잡힌 적 있는 고객
  const salesLeads = sorted.filter((l) => (l.meetings || 0) > 0 || ['booked', 'met', 'nego', 'trial', 'won', 'undecided'].includes(l.stage) || (byLead[l.id] || []).some((a) => a.type === 'book' || a.type === 'meet'))
  const sales = salesLeads.map((l) => {
    const meets = (byLead[l.id] || []).filter((a) => a.type === 'meet').slice(0, 5).map((a) => `${md(a.at)} ${short(a.text)}`)
    while (meets.length < 5) meets.push('')
    const t = l.trial || {}
    const qty = t.qty ?? (outs[l.id] || []).filter((s) => !l.contract?.date || d10(s.date) <= l.contract.date).reduce((n, s) => n + (Number(s.qty) || 0), 0)
    return [l.name, l.category || '', name(l.salesId), STAGE[l.stage]?.n || '', l.meetings || 0, ...meets,
      l.homeMeeting ? 'O' : '', t.type ? TRIAL_TYPE[t.type]?.n || '' : '', t.type || qty ? qty || '' : '', t.start || '',
      t.start && l.stage === 'trial' ? `${Math.min(trialDay(l, today), TRIAL_DAYS)}일차` : '', t.cost || '', t.costMemo || '',
      l.contract?.status ? CONTRACT[l.contract.status]?.n || '' : '', l.contract?.amount || '', l.contract?.date || '', l.stage === 'won' ? 'O' : '',
      l.appt?.at && l.appt.at >= today ? dt(l.appt.at) : '', ho(l)[1], short(l.lastText, 60), d10(l.updatedAt)]
  })

  // ③ 파트너샵 — 계약 완료(파트너샵) 고객
  const partner = sorted.filter((l) => l.stage === 'won').map((l) => {
    const o = (outs[l.id] || []).slice().sort((a, b) => d10(a.date).localeCompare(d10(b.date)))
    const p = l.partner || {}
    return [l.name, l.category || '', l.phone || '', l.contract?.date || d10(p.since), name(l.managerId || l.salesId),
      o.reduce((n, s) => n + (Number(s.qty) || 0), 0) || '', d10(o[o.length - 1]?.date), p.nextReorder || '',
      WEB3D_N[p.web3d] || '미설치', AISEC_N[p.aiSec] || '미세팅', p.aiUse || '', d10(p.checkedAt || l.lastManageAt), p.note || '']
  })

  return { tm, sales, partner }
}

// 0. 업종별 요약 — 업종(카테고리)마다 단계별 고객 수
export const SUMMARY = { tab: '0. 업종별 요약', head: ['업종', '전체', '발굴·통화 (TM)', '미팅 예약', '미팅 진행', '계약 협의', '예비샵', '파트너샵', '미결·보류·무산', '홈미팅', '예비샵 수량(병)', '파트너샵 web3d 운영', 'AI 비서 사용'] }
export function customerSummary(leads = []) {
  const by = {}
  for (const l of leads) {
    const c = l.category || '미분류'
    const o = (by[c] ||= { all: 0, tm: 0, booked: 0, met: 0, nego: 0, trial: 0, won: 0, closed: 0, home: 0, qty: 0, web3d: 0, ai: 0 })
    o.all++
    if (['new', 'called'].includes(l.stage)) o.tm++
    else if (['booked', 'met', 'nego', 'trial', 'won'].includes(l.stage)) o[l.stage]++
    else o.closed++
    if (l.homeMeeting) o.home++
    o.qty += Number(l.trial?.qty) || 0
    if (l.stage === 'won' && l.partner?.web3d === 'live') o.web3d++
    if (l.stage === 'won' && l.partner?.aiSec === 'using') o.ai++
  }
  const keys = Object.keys(by).sort((a, b) => (a === '미분류') - (b === '미분류') || by[b].all - by[a].all || a.localeCompare(b, 'ko'))   // 미분류는 맨 아래
  const row = (n, o) => [n, o.all, o.tm, o.booked, o.met, o.nego, o.trial, o.won, o.closed, o.home, o.qty, o.web3d, o.ai]
  const sum = keys.reduce((t, k) => { for (const f in by[k]) t[f] = (t[f] || 0) + by[k][f]; return t }, {})
  return [...keys.map((k) => row(k, by[k])), ...(keys.length ? [row('합계', sum)] : [])]
}

const q = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
export const sheetCsv = (head, rows) => '﻿' + [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')
