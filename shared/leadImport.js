// 고객발굴 — 엑셀·CSV 명단 읽기 (앱에서 고친 뒤 한꺼번에 등록)
import { CATEGORIES } from './constants.js'

export const IMPORT_FIELDS = [
  { k: 'name', n: '매장명', re: /매장|상호|업체|가게|샵|점포|회사|name/i },
  { k: 'person', n: '원장·담당자', re: /원장|대표|담당|성함|이름|고객명|person|owner/i },
  { k: 'phone', n: '연락처', re: /전화|연락처|휴대|핸드폰|폰|번호|tel|phone|mobile/i },
  { k: 'category', n: '업종', re: /업종|분류|카테고리|종류|category/i },
  { k: 'region', n: '지역', re: /지역|주소|위치|동네|구|address|region/i },
  { k: 'memo', n: '메모', re: /메모|비고|특이|내용|note|memo/i },
]

/** 머리줄로 열 맞추기 → { name: 0, phone: 2, ... } (못 찾으면 -1) */
export function guessColumns(head = []) {
  const used = new Set()
  const out = {}
  for (const f of IMPORT_FIELDS) {
    const i = head.findIndex((h, j) => !used.has(j) && f.re.test(String(h || '')))
    out[f.k] = i
    if (i >= 0) used.add(i)
  }
  // 머리줄이 없는 명단: 전화번호처럼 생긴 열을 찾아 연락처로
  if (out.phone < 0) { const j = head.findIndex((h) => /^0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}$/.test(String(h || '').trim())); if (j >= 0) out.phone = j }
  return out
}

/** 첫 줄이 머리줄인지 (글자가 필드 이름과 맞으면) */
export const looksLikeHead = (row = []) => row.some((c) => IMPORT_FIELDS.some((f) => f.re.test(String(c || ''))) && !/\d{3,}/.test(String(c || '')))

const digits = (s) => String(s || '').replace(/\D/g, '')
/** 전화번호 모양 맞추기: 01012345678 → 010-1234-5678 */
export function fmtPhone(v) {
  let d = digits(v)
  if (d.length === 10 && d.startsWith('10')) d = `0${d}`     // 엑셀이 앞 0을 지운 경우
  if (/^01\d{8,9}$/.test(d)) return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`
  if (/^02\d{7,8}$/.test(d)) return d.length === 9 ? `02-${d.slice(2, 5)}-${d.slice(5)}` : `02-${d.slice(2, 6)}-${d.slice(6)}`
  if (/^0\d{2}\d{7,8}$/.test(d)) return `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`
  return String(v || '').trim()
}
/** 업종을 앱의 업종 목록에 맞춤 (못 맞추면 글자 그대로) */
export function fitCategory(v) {
  const s = String(v || '').trim()
  if (!s) return ''
  const hit = CATEGORIES.find((c) => c === s || c.split('·').some((p) => p && s.includes(p)))
  return hit || s.slice(0, 20)
}

/** 표(2차원 배열) → 등록할 줄들 (중복 표시 포함) */
export function toRows(table = [], cols, existing = []) {
  const known = new Set(existing.map((l) => digits(l.phone)).filter(Boolean))
  const seen = new Set()
  return table.map((r) => {
    const get = (k) => (cols[k] >= 0 ? String(r[cols[k]] ?? '').trim() : '')
    const row = { name: get('name').slice(0, 40), person: get('person').slice(0, 20), phone: fmtPhone(get('phone')).slice(0, 20), category: fitCategory(get('category')), region: get('region').slice(0, 40), memo: get('memo').slice(0, 500) }
    const p = digits(row.phone)
    row.dup = p && known.has(p) ? 'app' : p && seen.has(p) ? 'file' : ''
    if (p) seen.add(p)
    row.on = !!row.name && !!row.phone && !row.dup
    return row
  }).filter((x) => x.name || x.phone)
}

/** CSV 글자 → 2차원 배열 (따옴표·쉼표·줄바꿈 처리) */
export function parseCsv(text = '') {
  const t = text.replace(/^\ufeff/, '')
  const rows = []; let row = [], cur = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) { if (c === '"' && t[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c; continue }
    if (c === '"') q = true
    else if (c === ',' || c === '\t') { row.push(cur); cur = '' } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = '' } else cur += c
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows.filter((r) => r.some((c) => String(c).trim()))
}
