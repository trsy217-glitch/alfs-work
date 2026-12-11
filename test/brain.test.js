// 알파 Brain(지식 쌓기·학습·찾기) + 업무 배정
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fakeDb } from './fakeDb.js'
import { routeJob, jobSections, jobsFor } from '../shared/jobs.js'
import { terms, keywordScore, rank, leadChunkText, logChunkText, cosine } from '../shared/brainText.js'

delete process.env.ANTHROPIC_API_KEY
delete process.env.GEMINI_API_KEY

test('업무 자동 배정: 낱말로 맡을 AI 고르기', () => {
  assert.equal(routeJob('상암 바디필라테스 2차 미팅 제안서 초안'), 'sales')
  assert.equal(routeJob('연말 인스타 카드뉴스 3장'), 'marketing')
  assert.equal(routeJob('이번 달 재고 확인'), 'stock')
  assert.equal(routeJob('영수증 정리'), 'finance')
  assert.equal(routeJob('합정 발굴 리스트 20곳'), 'scout')
  assert.equal(routeJob('다음 주 회의 안건 정리'), 'secretary')
})

test('브리핑: 맡은 업무 · 검토할 AI 결과', () => {
  const jobs = [
    { id: 1, title: '리스트 20곳', to: 'u2', by: 'u1', status: 'todo', due: '2026-12-13' },
    { id: 2, title: '제안서', to: 'ai:sales', agent: 'sales', by: 'u1', status: 'review' },
    { id: 3, title: '끝난 일', to: 'u2', by: 'u1', status: 'done' },
  ]
  assert.equal(jobsFor(jobs, 'u2').mine.length, 1)
  const s = jobSections(jobs, 'u1', () => '이소영')
  assert.equal(s.length, 1); assert.match(s[0].h, /검토 1건/); assert.match(s[0].items[0], /코디 · 제안서/)
  assert.match(jobSections(jobs, 'u2', () => '이소영')[0].items[0], /리스트 20곳 \(~12\/13\) · 이소영 배정/)
})

test('지식 조각·낱말 찾기·코사인', () => {
  const l = { id: 'b', name: '상암 바디필라테스', stage: 'met', calls: 2, meetings: 1, consult: { need: '회원 서비스', concerns: ['price'] } }
  assert.match(leadChunkText(l), /상암 바디필라테스[\s\S]*고민: 회원 서비스/)
  assert.equal(logChunkText(l, { type: 'prep', text: 'x' }), '')
  const t = logChunkText(l, { type: 'meet', at: '2026-12-10T10:00', by: 'u3', text: '가격 부담 질문', comments: [{ by: 'u1', text: '체험 6병 제안' }] }, () => '이자원')
  assert.match(t, /미팅 · 상암 바디필라테스\] 이자원\n가격 부담 질문\n {2}↳ 이자원: 체험 6병 제안/)
  assert.ok(keywordScore(terms('가격 부담'), terms(t)) > 0.5)
  const r = rank([{ id: 'a', terms: terms(t) }, { id: 'z', terms: terms('재고 입고') }], { qTerms: terms('가격 부담 고객') })
  assert.equal(r[0].c.id, 'a'); assert.equal(r.length, 1)
  assert.equal(Math.round(cosine([1, 0], [1, 0]) * 100), 100)
})

test('Brain: 고객 기록을 쌓고(바뀐 것만), 학습 프로필을 만들고, 기록 근거로 찾음 — 기존 자료는 그대로', async () => {
  const lead = { name: '상암 바디필라테스', stage: 'met', updatedAt: '2026-12-10T01:00:00Z', consult: { need: '회원 대상 웰니스 서비스', todo: '시음 날짜 잡기' } }
  globalThis.__ALFS_FAKE_DB = fakeDb({
    leads: { b: lead },
    'leads/b/logs': { l1: { type: 'meet', by: 'u3', at: '2026-12-10T01:00', text: '회원 대상 시음 이벤트로 시작하고 싶어 함. 가격 부담 질문.' }, l2: { type: 'prep', by: 'agent', at: '2026-12-10T02:00', text: '준비 메모' } },
    members: { u3: { name: '이자원', role: 'sales' } },
    minutes: { m1: { date: '2026-12-09', title: '주간 회의', agenda: ['시음 이벤트 표준안'], body: '시음 컵 100개 준비', updatedAt: '2026-12-09T09:00:00Z' } },
  })
  const OLD = ['leads', 'leads/b/logs', 'members', 'minutes']
  const snapOld = () => JSON.stringify(OLD.map((c) => globalThis.__ALFS_FAKE_DB.all(c)))
  const before = snapOld()
  const { syncBrain, askBrain, runJob } = await import('../api/_lib/brain.js')
  const r = await syncBrain()
  assert.deepEqual([r.leads, r.learned], [1, 1])
  const chunks = globalThis.__ALFS_FAKE_DB.all('brain')
  assert.deepEqual(chunks.map((c) => c.id).sort(), ['lead_b', 'log_b_l1', 'min_m1'])
  const prof = globalThis.__ALFS_FAKE_DB.all('customerBrain')[0]
  assert.equal(prof.id, 'b'); assert.equal(prof.needs, '회원 대상 웰니스 서비스'); assert.equal(prof.next, '시음 날짜 잡기')
  // 다시 돌려도 바뀐 게 없으면 새로 쓰지 않음
  const again = await syncBrain({ leadIds: ['b'] })
  assert.equal(again.learned, 0)
  // 찾기 (AI 키 없으면 관련 기록만)
  const a = await askBrain('가격 부담 말한 고객')
  assert.equal(a.engine, '낱말 검색'); assert.equal(a.sources[0].leadName, '상암 바디필라테스')
  // 기존 자료(고객 카드·기록·팀원·회의록)는 하나도 바뀌지 않음
  assert.equal(snapOld(), before)
  // AI 키가 없으면 맡긴 일은 '다시 맡기기'로
  await globalThis.__ALFS_FAKE_DB.collection('jobs').doc('j1').set({ title: '제안서 초안', to: 'ai:auto', by: 'u1', status: 'todo', at: 'x' })
  await assert.rejects(runJob('j1', { name: '이소영' }))
  const j = globalThis.__ALFS_FAKE_DB.all('jobs')[0]
  assert.equal(j.status, 'failed'); assert.equal(j.agent, 'sales')
  assert.equal(snapOld(), before)
  // 새로 쓰인 곳은 새 자리뿐
  const cols = new Set([...globalThis.__ALFS_FAKE_DB.store.keys()].map((k) => k.split('/').slice(0, -1).join('/')))
  for (const c of cols) assert.ok([...OLD, 'brain', 'customerBrain', 'system', 'jobs'].includes(c), `예상 밖의 쓰기: ${c}`)
  delete globalThis.__ALFS_FAKE_DB
})
