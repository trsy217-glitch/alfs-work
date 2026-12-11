// 알파 Brain 공용 — 기록을 지식 조각(chunk)으로 바꾸고, 낱말로 찾기 (임베딩이 없을 때도 동작)
import { STAGE } from './constants.js'

const KIND_N = { create: '발굴', call: '통화', book: '미팅 예약', meet: '미팅', contract: '계약', manage: '관리', order: '주문', note: '메모', trial: '예비샵', check: '체크' }

/** 고객 카드 → 프로필 조각 */
export function leadChunkText(l) {
  const c = l.consult || {}
  return [
    `매장 ${l.name}${l.category ? ` · ${l.category}` : ''}${l.region ? ` · ${l.region}` : ''}${l.person ? ` · ${l.person}` : ''}`,
    `단계 ${STAGE[l.stage]?.n || l.stage || ''} · 통화 ${l.calls || 0}회 · 미팅 ${l.meetings || 0}회`,
    l.memo && `메모: ${l.memo}`,
    l.contract?.amount && `계약 ${l.contract.status || ''} ${l.contract.amount}원`,
    c.need && `고민: ${c.need}`,
    (c.concern || c.concerns?.length) && `걱정: ${[...(c.concerns || []), c.concern].filter(Boolean).join(', ')}`,
    c.budget && `조건: ${c.budget}`,
    c.todo && `다음 할 일: ${c.todo}${c.due ? ` (${c.due})` : ''}`,
  ].filter(Boolean).join('\n')
}

/** 기록 한 건 → 조각 (댓글 포함). 에이전트가 만든 준비 메모·체크는 뺌 */
export function logChunkText(l, g, nameOf = () => '') {
  if (!g?.text || g.type === 'prep' || g.type === 'check') return ''
  const cm = (g.comments || []).map((c) => `  ↳ ${nameOf(c.by) || '팀원'}: ${c.text}`).join('\n')
  return `[${String(g.at || '').slice(0, 10)} · ${KIND_N[g.type] || g.type} · ${l.name}] ${nameOf(g.by) || ''}\n${g.text}${cm ? `\n${cm}` : ''}`.slice(0, 2400)
}

export function minutesChunkText(m) {
  return `[팀회의 ${m.date || ''}] ${m.title || ''}\n${(m.agenda || []).map((a) => `- ${typeof a === 'string' ? a : a.text || ''}`).join('\n')}\n${m.body || ''}`.slice(0, 3000)
}

/** 낱말 조각: 한글은 두 글자씩, 영문·숫자는 낱말 */
export function terms(s = '') {
  const out = new Set()
  for (const w of String(s).toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean)) {
    if (/[가-힣]/.test(w)) { if (w.length === 1) out.add(w); for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2)) } else if (w.length > 1) out.add(w)
  }
  return [...out]
}
export function keywordScore(qTerms, docTerms) {
  if (!qTerms.length || !docTerms?.length) return 0
  const set = new Set(docTerms)
  let hit = 0; for (const t of qTerms) if (set.has(t)) hit++
  return hit / qTerms.length
}

export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0
  let d = 0, x = 0, y = 0
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i] }
  return x && y ? d / Math.sqrt(x * y) : 0
}

/** 문자열 지문 (바뀐 조각만 다시 임베딩) */
export function textHash(s = '') { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }

/** 점수 매겨 위에서 n개 */
export function rank(chunks, { qTerms = [], qEmb = null, n = 8 }) {
  return chunks.map((c) => {
    const k = keywordScore(qTerms, c.terms)
    const v = qEmb && c.vec ? cosine(qEmb, c.vec) : 0
    return { c, score: qEmb && c.vec ? v + 0.15 * k : k }
  }).filter((x) => x.score > (qEmb ? 0.3 : 0.15)).sort((a, b) => b.score - a.score).slice(0, n)
}
