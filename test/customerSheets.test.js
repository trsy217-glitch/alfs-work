// 고객 리스트 3시트: TM명단 · 영업·예비샵 · 파트너샵
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { customerSheets, customerSummary, SHEETS, SUMMARY, sheetCsv } from '../shared/customerSheets.js'

const members = [{ id: 't1', name: '황은경', role: 'tm' }, { id: 's1', name: '이자원', role: 'sales' }, { id: 'm1', name: '김민수', role: 'manager' }]
const leads = [
  { id: 'a', name: '합정 카페', person: '박원장', phone: '010-1', category: '카페', region: '합정', tmId: 't1', stage: 'called', calls: 2, createdAt: '2026-12-01T00:00:00Z', lastText: '부재' },
  { id: 'b', name: '상암 필라테스', category: '필라테스·요가', tmId: 't1', salesId: 's1', stage: 'trial', meetings: 2, homeMeeting: true, trial: { type: 'consign', start: '2026-12-10', qty: 6, cost: 30000, costMemo: '시음 컵' }, createdAt: '2026-12-02T00:00:00Z' },
  { id: 'c', name: '연남 스킨랩', category: '뷰티·피부샵', phone: '010-3', tmId: 't1', salesId: 's1', managerId: 'm1', stage: 'won', meetings: 3, contract: { status: 'won', amount: 600000, date: '2026-12-05' }, partner: { nextReorder: '2027-02-03', web3d: 'live', aiSec: 'using', aiUse: '하루 3회' }, createdAt: '2026-11-20T00:00:00Z' },
  { id: 'd', name: '거절 약국', tmId: 't1', stage: 'lost', calls: 1, createdAt: '2026-12-03T00:00:00Z' },
]
const activity = [
  { leadId: 'a', type: 'call', result: 'noanswer', at: '2026-12-02T01:00:00Z', text: '부재' },
  { leadId: 'a', type: 'call', result: 'callback', at: '2026-12-03T01:00:00Z', text: '다시 연락' },
  { leadId: 'b', type: 'book', apptAt: '2026-12-06T14:00', at: '2026-12-04T01:00:00Z' },
  { leadId: 'b', type: 'meet', at: '2026-12-06T05:00:00Z', text: '[원장·대표 · 반응 긍정]\n■ 고민: 회원 서비스' },
  { leadId: 'b', type: 'meet', at: '2026-12-09T05:00:00Z', text: '시음 이벤트 합의' },
  { leadId: 'd', type: 'call', result: 'reject', at: '2026-12-03T02:00:00Z' },
]
const stock = [{ kind: 'out', leadId: 'c', qty: 10, date: '2026-12-05' }, { kind: 'out', leadId: 'c', qty: 4, date: '2026-12-12' }]

test('고객 시트: TM명단 → 영업·예비샵 → 파트너샵', () => {
  const s = customerSheets({ leads, activity, stock, members }, '2026-12-13')
  assert.equal(s.tm.length, 4)
  assert.deepEqual(s.tm[1].slice(0, 2), ['2026-12-01', '합정 카페'])
  const a = s.tm.find((r) => r[1] === '합정 카페')
  assert.deepEqual([a[6], a[7], a[9], a[10], a[11], a[12]], ['황은경', 2, '다시 연락 요청', '', 1, ''])
  const b = s.tm.find((r) => r[1] === '상암 필라테스'); assert.equal(b[10], 'O 12/6')
  assert.equal(s.tm.find((r) => r[1] === '거절 약국')[12], 'O')
  assert.equal(s.sales.length, 2)
  const sb = s.sales.find((r) => r[0] === '상암 필라테스')
  assert.equal(sb[5], '12/6 원장·대표 · 반응 긍정] ■ 고민: 회원 서비스'.replace('원장·대표 · 반응 긍정] ', ''))
  assert.equal(sb[6], '12/9 시음 이벤트 합의')
  assert.deepEqual(sb.slice(10, 17), ['O', '위탁', 6, '2026-12-10', '4일차', 30000, '시음 컵'])
  assert.equal(s.partner.length, 1)
  assert.deepEqual(s.partner[0].slice(3, 11), ['2026-12-05', '김민수', 14, '2026-12-12', '2027-02-03', '운영 중', '사용 중', '하루 3회'])
  for (const sh of SHEETS) for (const r of s[sh.k]) assert.equal(r.length, sh.head.length, `${sh.k} 열 개수`)
  assert.ok(sheetCsv(SHEETS[0].head, s.tm).startsWith('﻿등록일,매장명'))
})

test('0. 업종별 요약: 업종(카테고리)마다 단계별 수 + 합계, 탭 이름에 번호', () => {
  const sum = customerSummary(leads)
  assert.deepEqual(sum.map((r) => r[0]), ['뷰티·피부샵', '카페', '필라테스·요가', '미분류', '합계'])
  const p = sum.find((r) => r[0] === '필라테스·요가'); assert.deepEqual(p.slice(1, 11), [1, 0, 0, 0, 0, 1, 0, 0, 1, 6])
  assert.deepEqual(sum[sum.length - 1].slice(1, 9), [4, 1, 0, 0, 0, 1, 1, 1])
  for (const r of sum) assert.equal(r.length, SUMMARY.head.length)
  assert.deepEqual([SUMMARY.tab, ...SHEETS.map((x) => x.tab)], ['0. 업종별 요약', '1. TM 명단', '2. 영업·미팅·예비샵', '3. 파트너샵'])
})

test('고객 시트 — 진행 상황 열 (보류·거절 사유 · 다시 연락 · 영업부 전달 · 다음 미팅)', async () => {
  const { customerSheets: cs, SHEETS: S } = await import('../shared/customerSheets.js')
  const members = [{ id: 's1', name: '김현수', role: 'sales' }, { id: 's2', name: '이자원', role: 'sales' }, { id: 't', name: '황은경', role: 'tm' }]
  const leads = [
    { id: 'a', name: '보류집', stage: 'hold', holdUntil: '2027-01-05T10:00', createdAt: '2026-12-01', updatedAt: '2026-12-17T01:00:00Z' },
    { id: 'b', name: '전달집', stage: 'booked', appt: { at: '2026-12-19T15:00' }, createdAt: '2026-12-02', handoff: { at: '2026-12-19T15:00', byName: '황은경', createdAt: '2026-12-17T01:00:00Z', acks: { s1: '2026-12-17T02:00:00Z' } } },
  ]
  const activity = [{ leadId: 'a', type: 'note', text: '보류 · 원장님 해외 출장', at: '2026-12-17T01:00:00Z' }]
  const d = cs({ leads, activity, members }, '2026-12-17')
  const H = Object.fromEntries(S.map((x) => [x.k, x.head]))
  for (const k of ['tm', 'sales', 'partner']) for (const r of d[k]) assert.equal(r.length, H[k].length, k)
  const col = (k, row, h) => row[H[k].indexOf(h)]
  assert.equal(col('tm', d.tm[0], '보류·거절 사유'), '보류 · 원장님 해외 출장')
  assert.equal(col('tm', d.tm[0], '다시 연락'), '1/5 10:00')
  assert.equal(col('tm', d.tm[1], '영업부 전달 (미팅)'), '12/19 15:00 · 황은경')
  assert.equal(col('tm', d.tm[1], '전달 확인'), '김현수 ✔ · 이자원 ☐')
  assert.equal(col('sales', d.sales[0], '다음 미팅'), '12/19 15:00')
})
