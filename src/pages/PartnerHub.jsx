import { useRef, useState } from 'react'
import { callAgent } from '../store.js'
import { FAIRY_TOPICS } from '../../shared/fairy.js'

/** 파트너샵 — 파트너샵 시스템(준비 중) + 알프스 요정 AI 비서 */
export default function PartnerHub({ ctx }) {
  const [msgs, setMsgs] = useState([{ me: false, text: '안녕하세요, 알프스 요정이에요 🧚 파트너샵 시스템, 오륜미네랄 제품, 알프스 워크 사용법을 안내해 드려요. 무엇이 궁금하세요?' }])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef(null)
  const send = async (text) => {
    const t = String(text || q).trim(); if (!t || busy) return
    const next = [...msgs, { me: true, text: t }]
    setMsgs(next); setQ(''); setBusy(true)
    const r = await callAgent('fairy', { q: t, history: next.slice(-7, -1) })
    setBusy(false)
    setMsgs((m) => [...m, { me: false, text: r.offline ? `${r.reason}` : r.error || r.answer || '답을 받지 못했어요. 다시 물어봐 주세요.' }])
    setTimeout(() => box.current?.scrollTo({ top: 1e6, behavior: 'smooth' }), 50)
  }
  return (
    <div className="stack">
      <div className="page-h"><h1 className="h">파트너샵</h1></div>
      <section className="card ph-soon">
        <b>파트너샵 시스템 · 준비 중</b>
        <p className="muted">파트너샵 원장님이 직접 쓰는 공간이 여기에 생겨요. 지금은 카테고리만 열어 두었고, 아래 알프스 요정이 안내를 맡아요.</p>
        <ul className="ph-plan">
          <li>주문·재발주 요청</li><li>입고·정산 내역</li><li>판매 자료실 (POP·안내문)</li><li>매장 교육·공지</li>
        </ul>
      </section>

      <section className="card fairy">
        <div className="fairy-h"><span className="fairy-face" aria-hidden="true">🧚</span><div><b>알프스 요정</b><small className="muted">파트너샵 전용 AI 비서 · 시스템 · 제품 · 알프스 워크 안내</small></div></div>
        <div className="fairy-topics">
          {FAIRY_TOPICS.map((t) => (
            <div key={t.k}><span className="chip">{t.n}</span>{t.q.map((x) => <button type="button" key={x} className="link small" onClick={() => send(x)} disabled={busy}>{x}</button>)}</div>
          ))}
        </div>
        <div className="fairy-log" ref={box} aria-live="polite">
          {msgs.map((m, i) => <p key={i} className={m.me ? 'me' : 'bot'}>{m.text}</p>)}
          {busy && <p className="bot muted">요정이 찾아보는 중…</p>}
        </div>
        <form className="fairy-in" onSubmit={(e) => { e.preventDefault(); send() }}>
          <input className="inp" value={q} maxLength={500} onChange={(e) => setQ(e.target.value)} placeholder="예: 예비샵 7일 동안 무엇을 하나요?" />
          <button className="btn-primary" disabled={busy || !q.trim()}>묻기</button>
        </form>
        <p className="muted small">제품 효능·질병 관련 질문에는 답하지 않아요(일반식품). 공급가·계약 조건은 담당 매니저가 안내해요.</p>
      </section>
    </div>
  )
}
