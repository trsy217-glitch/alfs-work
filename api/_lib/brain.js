// 알파 Brain — 팀 기록이 쌓이는 지식창고(RAG) + 고객별 학습 프로필 + 맡긴 업무 처리
//
//   brain/{id}          지식 조각 { leadId, leadName, kind: lead|log|minutes|job, text, at, by, h(지문), terms[], emb(base64 float32) }
//   customerBrain/{id}  고객별로 학습한 프로필 { name, summary, needs, concerns, traits[], buying, next, risk, facts, updatedAt, engine }
//   system/brain        { chunks, customers, lastSync, embed }
//
// 기존 자료(고객 카드·기록·회의록)는 읽기만 합니다. 쓰는 곳은 위 세 곳과 jobs 뿐이에요.
// 임베딩: Gemini 임베딩(GEMINI_API_KEY 있을 때) — 없으면 낱말 검색으로도 동작합니다.
import { db, iso, list, logRun, inc } from './admin.js'
import { ask, pickJson, hasAI, hasGemini } from './ai.js'
import { leadChunkText, logChunkText, minutesChunkText, terms, textHash, rank } from '../../shared/brainText.js'
import { AI_NICK, routeJob } from '../../shared/jobs.js'
import { AGENT } from '../../shared/constants.js'
import { AD_GUIDE } from '../../shared/adRules.js'
import { kst } from '../../shared/time.js'

const EMBED_MODEL = () => process.env.BRAIN_EMBED_MODEL || 'gemini-embedding-001'
const DIM = 768

/* ── 임베딩 ── */
const toB64 = (arr) => Buffer.from(new Float32Array(arr).buffer).toString('base64')
const fromB64 = (s) => { if (!s) return null; const b = Buffer.from(s, 'base64'); return Array.from(new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4)) }

export async function embed(texts, task = 'RETRIEVAL_DOCUMENT') {
  if (!hasGemini() || !texts.length) return texts.map(() => null)
  if (globalThis.__ALFS_FAKE_EMBED) return texts.map(globalThis.__ALFS_FAKE_EMBED) // 테스트용
  const out = []
  for (let i = 0; i < texts.length; i += 50) {
    const part = texts.slice(i, i + 50)
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL()}:batchEmbedContents`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({ requests: part.map((t) => ({ model: `models/${EMBED_MODEL()}`, content: { parts: [{ text: t.slice(0, 6000) }] }, taskType: task, outputDimensionality: DIM })) }),
      })
      if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 160)}`)
      const j = await r.json()
      out.push(...part.map((_, k) => j.embeddings?.[k]?.values || null))
    } catch (e) { console.error('embed', e.message); out.push(...part.map(() => null)) }
  }
  return out
}

/* ── 지식 쌓기 ── */
async function nameMap() { return Object.fromEntries(list(await db().collection('members').get()).map((m) => [m.id, m.name])) }

/** 고객 한 곳의 카드·기록을 지식 조각으로 맞추고, 바뀐 것만 다시 임베딩. → 새로 생긴 조각 수 */
async function syncLead(lead, names) {
  const d = db()
  const nameOf = (id) => (id === 'agent' ? 'AI' : names[id] || '')
  const logs = list(await d.collection('leads').doc(lead.id).collection('logs').orderBy('at', 'asc').limit(300).get())
  const want = [{ id: `lead_${lead.id}`, kind: 'lead', text: leadChunkText(lead), at: lead.updatedAt || iso(), by: '' }]
  for (const g of logs) { const t = logChunkText(lead, g, nameOf); if (t) want.push({ id: `log_${lead.id}_${g.id}`, kind: 'log', text: t, at: g.at, by: g.by || '' }) }
  const haveList = list(await d.collection('brain').where('leadId', '==', lead.id).get())
  const have = Object.fromEntries(haveList.map((c) => [c.id, c]))
  // 고객 카드에서 지워진 기록의 지식 조각은 정리 — 지운 기록을 Brain 이 계속 기억(학습)하지 않게
  const wantIds = new Set(want.map((w) => w.id))
  const stale = haveList.filter((c) => c.kind === 'log' && !wantIds.has(c.id))
  for (const c of stale) await d.collection('brain').doc(c.id).delete()
  const todo = want.filter((w) => have[w.id]?.h !== textHash(w.text))
  if (!todo.length && !stale.length) return { added: 0, changed: 0, pruned: 0, total: want.length }
  const vecs = await embed(todo.map((w) => w.text))
  let added = 0
  for (let i = 0; i < todo.length; i++) {
    const w = todo[i]
    if (!have[w.id]) added++
    await d.collection('brain').doc(w.id).set({ leadId: lead.id, leadName: lead.name || '', kind: w.kind, text: w.text, at: w.at, by: w.by, h: textHash(w.text), terms: terms(w.text).slice(0, 400), emb: vecs[i] ? toB64(vecs[i]) : null, syncedAt: iso() })
  }
  return { added, changed: todo.length + stale.length, pruned: stale.length, total: want.length }
}

/** 고객별 학습 — 쌓인 조각을 읽고 '이 고객은 어떤 사람인가'를 다시 정리 */
export async function learnCustomer(lead) {
  const d = db()
  const chunks = list(await d.collection('brain').where('leadId', '==', lead.id).get()).sort((a, b) => String(a.at).localeCompare(String(b.at)))
  const body = chunks.map((c) => c.text).join('\n\n').slice(-12000)
  let prof = null, engine = '규칙'
  if (hasAI() && chunks.length > 1) {
    const prompt = `알프스(오륜미네랄 총판) 영업팀이 쌓은 한 매장의 기록입니다. 이 고객을 다음에 만나는 팀원이 바로 쓸 수 있게 '학습 프로필'을 만드세요.
기록에 없는 사실은 지어내지 말고, 모르면 빈 문자열로 두세요.

${body}

아래 JSON 하나만 답하세요.
{"summary": 이 고객을 2문장으로, "needs": 고객이 원하는 것·고민 한 줄, "concerns": 걱정·반대 의견 한 줄, "traits": [성향·의사결정 방식 짧은 말 2~4개], "buying": 구매 조건·발주 패턴 한 줄, "next": 다음에 하면 좋은 행동 한 줄, "risk": 놓칠 위험 한 줄}
${AD_GUIDE}`
    try {
      const r = await ask('prep', { text: prompt, maxTokens: 700, json: true })
      prof = pickJson(r.text); engine = r.engine
    } catch (e) { console.error('learn', e.message) }
  }
  const c = lead.consult || {}
  prof ||= { summary: `${lead.name} · 기록 ${chunks.length}건`, needs: c.need || '', concerns: [...(c.concerns || []), c.concern].filter(Boolean).join(', '), traits: [], buying: c.budget || '', next: c.todo || '', risk: '' }
  const s = (v, n = 200) => String(v || '').slice(0, n)
  const row = { name: lead.name || '', summary: s(prof.summary, 300), needs: s(prof.needs), concerns: s(prof.concerns), traits: (Array.isArray(prof.traits) ? prof.traits : []).slice(0, 5).map((t) => s(t, 30)), buying: s(prof.buying), next: s(prof.next), risk: s(prof.risk), facts: chunks.length, stage: lead.stage || '', updatedAt: iso(), engine }
  await d.collection('customerBrain').doc(lead.id).set(row)
  return row
}

/** 쌓기 + 학습. leadIds 를 주면 그 고객만, 아니면 지난번 이후 바뀐 고객부터 max 곳 */
export async function syncBrain({ leadIds = null, max = 15, minutes = true } = {}) {
  const d = db()
  const stRef = d.collection('system').doc('brain')
  const st = (await stRef.get()).data() || {}
  const since = st.lastSync || '1970-01-01'
  const names = await nameMap()
  let leads
  if (leadIds?.length) leads = (await Promise.all(leadIds.slice(0, 20).map((id) => d.collection('leads').doc(String(id)).get()))).filter((s) => s.exists).map((s) => ({ id: s.id, ...s.data() }))
  else leads = list(await d.collection('leads').where('updatedAt', '>', since).orderBy('updatedAt', 'asc').limit(max).get())
  let added = 0, learned = 0, pruned = 0, last = since
  for (const l of leads) {
    const r = await syncLead(l, names)
    added += r.added; pruned += r.pruned || 0
    if (r.changed) { await learnCustomer(l); learned++ }
    if (!leadIds && l.updatedAt > last) last = l.updatedAt
  }
  // 팀회의 기록도 지식으로
  if (minutes && !leadIds) {
    const ms = list(await d.collection('minutes').where('updatedAt', '>', st.minutesSync || '1970-01-01').orderBy('updatedAt', 'asc').limit(20).get())
    const vecs = await embed(ms.map(minutesChunkText))
    for (let i = 0; i < ms.length; i++) {
      const m = ms[i], text = minutesChunkText(m), ref = d.collection('brain').doc(`min_${m.id}`)
      if (!(await ref.get()).exists) added++
      await ref.set({ leadId: null, leadName: '', kind: 'minutes', text, at: m.updatedAt || m.date || iso(), by: m.createdBy || '', h: textHash(text), terms: terms(text).slice(0, 400), emb: vecs[i] ? toB64(vecs[i]) : null, syncedAt: iso() })
    }
    if (ms.length) await stRef.set({ minutesSync: ms[ms.length - 1].updatedAt }, { merge: true })
  }
  const customers = leadIds ? null : (await d.collection('customerBrain').get()).size
  await stRef.set({ ...(leadIds ? {} : { lastSync: last }), chunks: inc(added - pruned), ...(customers != null ? { customers } : {}), embed: hasGemini() ? EMBED_MODEL() : '낱말 검색', at: iso() }, { merge: true })
  if (learned && leadIds) await stRef.set({ customers: (await d.collection('customerBrain').get()).size }, { merge: true })
  return { leads: leads.length, added, learned, pruned }
}

/* ── 찾기 ── */
export async function search(q, { leadId = null, n = 8 } = {}) {
  const d = db()
  const base = leadId ? d.collection('brain').where('leadId', '==', leadId) : d.collection('brain').orderBy('at', 'desc').limit(1500)
  const chunks = list(await base.get()).map((c) => ({ ...c, vec: fromB64(c.emb) }))
  const [qEmb] = await embed([q], 'RETRIEVAL_QUERY')
  return rank(chunks, { qTerms: terms(q), qEmb, n })
}

/** 질문 → 쌓인 기록만 근거로 답 (출처 번호) */
export async function askBrain(q, { leadId = null, who = null } = {}) {
  const hits = await search(q, { leadId, n: 8 })
  const prof = leadId ? (await db().collection('customerBrain').doc(leadId).get()).data() : null
  const ctx = hits.map((h, i) => `[${i + 1}] ${h.c.text}`).join('\n\n')
  if (!hasAI()) {
    return { answer: hits.length ? '아직 AI 엔진 키가 없어 관련 기록만 찾아 드려요.' : '관련 기록을 찾지 못했어요.', sources: hits.map(src), engine: '낱말 검색' }
  }
  const prompt = `${kst().date} · 당신은 알프스(오륜미네랄 총판) AI 비서팀 총괄 '알파'입니다. 팀원${who ? ` ${who.name}` : ''}의 질문에, 아래 자료만 근거로 한국어로 짧고 바로 쓸 수 있게 답하세요.
문장 끝에 근거 번호를 [1]처럼 붙이세요. 자료에 없으면 '기록에 없어요'라고 말하고 지어내지 마세요.
${prof ? `\n이 고객 학습 프로필: ${prof.summary} / 원함: ${prof.needs} / 걱정: ${prof.concerns} / 다음: ${prof.next}\n` : ''}
자료:
${ctx || '(관련 기록 없음)'}

질문: ${q}
${AD_GUIDE}`
  const { text, engine } = await ask('prep', { text: prompt, maxTokens: 700 })
  return { answer: text.replace(/\*\*/g, '').trim().slice(0, 2000), sources: hits.map(src), engine }
}
const src = (h, i) => ({ n: i + 1, leadId: h.c.leadId || null, leadName: h.c.leadName || '', kind: h.c.kind, at: h.c.at, text: h.c.text.slice(0, 160), score: Math.round(h.score * 100) / 100 })

/* ── 맡긴 업무 처리 (AI 비서팀) ── */
export async function runJob(id, who) {
  const d = db()
  const ref = d.collection('jobs').doc(String(id))
  const s = await ref.get()
  if (!s.exists) throw new Error('맡긴 일을 찾지 못했어요')
  const j = { id: s.id, ...s.data() }
  if (!String(j.to).startsWith('ai:')) return j
  const agent = j.to === 'ai:auto' ? routeJob(`${j.title} ${j.detail || ''}`) : j.to.slice(3)
  await ref.update({ status: 'doing', agent, startedAt: iso() })
  try {
    const q = `${j.title}\n${j.detail || ''}`
    const hits = await search(q, { leadId: j.leadId || null, n: 6 })
    const prof = j.leadId ? (await d.collection('customerBrain').doc(j.leadId).get()).data() : null
    const prompt = `${kst().date} · 당신은 알프스(오륜미네랄 총판) AI 비서팀 '${AI_NICK[agent]}'(${AGENT[agent]?.n || ''} 담당 · ${AGENT[agent]?.does || ''})입니다.
${who?.name || '팀'}님이 맡긴 일을 바로 쓸 수 있는 결과물(초안)로 만드세요. 밖으로 보내거나 확정하지 말고, 사람이 검토할 초안만 씁니다.
맡긴 일: ${j.title}
${j.detail ? `자세히: ${j.detail}\n` : ''}${j.leadName ? `고객: ${j.leadName}\n` : ''}${prof ? `고객 학습 프로필: ${prof.summary} / 원함: ${prof.needs} / 걱정: ${prof.concerns} / 다음: ${prof.next}\n` : ''}
참고 기록 (근거로 쓴 곳에 [번호]):
${hits.map((h, i) => `[${i + 1}] ${h.c.text}`).join('\n\n') || '(관련 기록 없음)'}

형식: 제목 한 줄 → 본문(필요하면 '- ' 목록) → 마지막 줄 '확인할 것:' (사람이 결정할 것). 기록에 없는 사실은 지어내지 마세요.
${AD_GUIDE}`
    const { text, engine } = await ask(agent === 'marketing' ? 'draft' : 'prep', { text: prompt, maxTokens: 1400 })
    const result = text.replace(/\*\*/g, '').replace(/^#+\s*/gm, '').trim().slice(0, 4000)
    const done = { status: 'review', result, engine, doneAt: iso(), sources: hits.map(src).slice(0, 6) }
    await ref.update(done)
    await logRun(agent, `맡긴 일 · ${j.title}`.slice(0, 110), result.slice(0, 600), { engine, by: j.by, leadId: j.leadId || null, jobId: j.id })
    return { ...j, agent, ...done }
  } catch (e) {
    await ref.update({ status: 'failed', note: String(e.message || e).slice(0, 200) })
    throw e
  }
}

/** 검토 끝난 AI 결과는 지식으로 (다음 일에 참고) */
export async function keepJob(id) {
  const s = await db().collection('jobs').doc(String(id)).get()
  if (!s.exists || !s.data().result) return false
  const j = s.data(), text = `[맡긴 일 결과 · ${j.title}]${j.leadName ? ` · ${j.leadName}` : ''}\n${j.result}`.slice(0, 3000)
  const [v] = await embed([text])
  await db().collection('brain').doc(`job_${s.id}`).set({ leadId: j.leadId || null, leadName: j.leadName || '', kind: 'job', text, at: j.doneAt || iso(), by: j.by || '', h: textHash(text), terms: terms(text).slice(0, 400), emb: v ? toB64(v) : null, syncedAt: iso() })
  await db().collection('system').doc('brain').set({ chunks: inc(1) }, { merge: true })
  return true
}
