import { useMemo, useState } from 'react'
import { IMPORT_FIELDS, guessColumns, looksLikeHead, parseCsv, toRows } from '../../shared/leadImport.js'
import { CATEGORIES } from '../../shared/constants.js'
import { createLeads } from '../store.js'
import { PersonPick, Sheet } from '../ui.jsx'

/** 고객발굴 — 엑셀(xlsx)·CSV 명단 올리기 → 앱에서 고치고 → 한꺼번에 등록 */
export default function LeadImport({ ctx, onClose }) {
  const [table, setTable] = useState(null)   // 원본 표 (머리줄 뺀 것)
  const [head, setHead] = useState([])
  const [cols, setCols] = useState({})
  const [rows, setRows] = useState([])
  const [tm, setTm] = useState(['tm', 'admin'].includes(ctx.me.role) ? ctx.user.id : '')
  const [file, setFile] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = async (f) => {
    setErr(''); setFile(f.name)
    try {
      let all
      if (/\.(xlsx|xlsm)$/i.test(f.name)) { const { default: readXlsxFile } = await import('read-excel-file'); all = (await readXlsxFile(f)).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c ?? ''))) } else if (/\.(csv|txt|tsv)$/i.test(f.name)) all = parseCsv(await f.text())
      else return setErr('엑셀(.xlsx)이나 CSV 파일을 골라 주세요. (.xls 는 엑셀에서 .xlsx 로 다시 저장해 주세요)')
      all = all.filter((r) => r.some((c) => String(c).trim()))
      if (!all.length) return setErr('파일에 내용이 없어요.')
      const hasHead = looksLikeHead(all[0])
      const h = hasHead ? all[0].map(String) : all[0].map((_, i) => `${i + 1}열`)
      const body = hasHead ? all.slice(1) : all
      const c = guessColumns(hasHead ? h : all[0])
      setHead(h); setTable(body); setCols(c); setRows(toRows(body, c, ctx.data.leads))
    } catch (e) { setErr(`파일을 읽지 못했어요. (${String(e?.message || e).slice(0, 80)})`) }
  }
  const remap = (k, i) => { const c = { ...cols, [k]: Number(i) }; setCols(c); setRows(toRows(table, c, ctx.data.leads)) }
  const edit = (i, k, v) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const picked = rows.filter((r) => r.on && r.name.trim() && r.phone.trim())
  const dupN = rows.filter((r) => r.dup).length
  const cats = useMemo(() => [...new Set([...CATEGORIES, ...rows.map((r) => r.category).filter(Boolean)])], [rows])

  const submit = async () => {
    if (!picked.length) return setErr('등록할 줄을 하나 이상 체크해 주세요. (매장명·연락처가 있어야 해요)')
    setBusy(true); setErr('')
    try {
      const n = await createLeads(ctx.user, picked.map((r) => ({ name: r.name.trim(), person: r.person.trim(), phone: r.phone.trim(), category: r.category, region: r.region.trim(), memo: [r.memo.trim(), `명단 올리기 · ${file}`].filter(Boolean).join('\n'), tmId: tm || null })))
      ctx.say(`${n}곳을 고객발굴 명단에 등록했어요`); onClose()
    } catch (e) { setErr(`등록하지 못했어요. (${String(e?.message || e).slice(0, 80)})`) } finally { setBusy(false) }
  }

  return (
    <Sheet title="📄 엑셀 명단 올리기" onClose={onClose} busy={busy} onSubmit={table ? submit : undefined} submitLabel={`${picked.length}곳 등록`} wide>
      {!table ? (
        <div className="imp-drop">
          <label className="imp-file">
            <input type="file" accept=".xlsx,.xlsm,.csv,.tsv,.txt" onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
            <b>엑셀(.xlsx)·CSV 파일 고르기</b>
            <small>첫 줄에 '매장명 · 원장 · 연락처 · 업종 · 지역 · 메모' 같은 머리줄이 있으면 열을 알아서 맞춰요. 올린 뒤 여기서 고치고 등록해요.</small>
          </label>
        </div>
      ) : <>
        <p className="muted small">{file} · {rows.length}줄 · 등록 {picked.length}곳{dupN ? ` · 중복 ${dupN}줄은 체크를 꺼 뒀어요` : ''}</p>
        <div className="imp-map">
          {IMPORT_FIELDS.map((f) => (
            <label key={f.k}><span>{f.n}</span>
              <select className="inp" value={cols[f.k] ?? -1} onChange={(e) => remap(f.k, e.target.value)}>
                <option value={-1}>— 없음 —</option>
                {head.map((h, i) => <option key={i} value={i}>{h || `${i + 1}열`}</option>)}
              </select>
            </label>
          ))}
          <label><span>담당 TM</span><PersonPick id="imp-tm" ctx={ctx} role="tm" value={tm} onChange={setTm} /></label>
        </div>
        <datalist id="imp-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
        <div className="imp-wrap">
          <table className="cs-table imp-table">
            <thead><tr><th className="n"><input type="checkbox" checked={rows.length > 0 && rows.every((r) => r.on)} onChange={(e) => setRows((rs) => rs.map((r) => ({ ...r, on: e.target.checked })))} aria-label="모두 체크" /></th>{IMPORT_FIELDS.map((f) => <th key={f.k}>{f.n}</th>)}<th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className={r.dup ? 'imp-dup' : !r.on ? 'imp-off' : ''}>
                  <td className="n"><input type="checkbox" checked={r.on} onChange={(e) => edit(i, 'on', e.target.checked)} aria-label={`${i + 1}번 줄 등록`} /></td>
                  {IMPORT_FIELDS.map((f) => (
                    <td key={f.k} data-l={f.n}><input className="imp-cell" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} value={r[f.k]} list={f.k === 'category' ? 'imp-cats' : undefined} onChange={(e) => edit(i, f.k, e.target.value)} aria-label={`${i + 1}번 ${f.n}`} /></td>
                  ))}
                  <td>{r.dup && <small className="imp-tag">{r.dup === 'app' ? '이미 등록됨' : '파일 안 중복'}</small>}<button type="button" className="x" aria-label="줄 지우기" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="imp-foot">
          <button type="button" className="btn-ghost sm" onClick={() => setRows((rs) => [...rs, { name: '', person: '', phone: '', category: '', region: '', memo: '', on: true, dup: '' }])}>+ 줄 추가</button>
          <button type="button" className="link small" onClick={() => { setTable(null); setRows([]) }}>다른 파일</button>
        </div>
      </>}
      {err && <p className="err">{err}</p>}
    </Sheet>
  )
}
