import { useEffect, useState } from 'react'
import { callAgent, saveSettings, watchSecReports } from '../store.js'
import { fmtAgo } from '../../shared/time.js'

const KIND = { daily: '오늘 브리핑', weekly: '주간 브리핑', ceo: '대표비서 팀 보고' }

/** 대표실 맨 위 — 내 개인비서 보고 (대표는 대표비서 팀 보고 + 직원별 보고) */
export function SecretaryCard({ ctx }) {
  const [rows, setRows] = useState([])
  const [who, setWho] = useState('me')
  const [busy, setBusy] = useState(false)
  useEffect(() => watchSecReports(ctx.isAdmin ? null : ctx.user.id, setRows, 60), [ctx.isAdmin, ctx.user.id])
  const mine = rows.filter((r) => r.uid === ctx.user.id)
  const pickList = who === 'me' ? mine : rows.filter((r) => r.uid === who && r.kind !== 'ceo')
  const cur = pickList[0]
  const ceo = ctx.isAdmin ? mine.find((r) => r.kind === 'ceo') : null
  const make = async (kind) => { setBusy(true); const r = await callAgent('secretaryNow', { kind }); setBusy(false); ctx.say(r.offline ? r.reason : r.error || `개인비서 보고 ${r.n}명을 만들었어요`) }
  const show = who === 'me' && ctx.isAdmin && ceo && (!cur || cur.kind !== 'ceo') ? ceo : cur
  return (
    <section className="card sec-card">
      <div className="sec-h">
        <b>🧑‍💼 {who === 'me' ? '내 개인비서' : `${ctx.nameOf(who)}님 개인비서`}</b>
        {ctx.isAdmin && (
          <select className="inp" value={who} onChange={(e) => setWho(e.target.value)} aria-label="누구의 보고">
            <option value="me">나 (대표비서 팀 보고)</option>
            {ctx.people.filter((m) => m.id !== ctx.user.id).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
        {show && <span className="muted small">{KIND[show.kind]} · {fmtAgo(show.at)}</span>}
      </div>
      {show ? (
        <div className="sec-body">
          {(show.sections || []).map((s) => (
            <div key={s.h} className="sec-s"><b>{s.h}</b><ul>{s.items.map((i, k) => <li key={k}>{i}</li>)}</ul></div>
          ))}
        </div>
      ) : <p className="muted small">매일 아침 브리핑 시각에 개인비서가 어제 한 일(업무일지)·오늘 일정·할 일·수행할 것·알릴 것을 정리해 드려요. 일요일 아침엔 주간 브리핑. 텔레그램을 연결하면 아침 브리핑에 함께 와요.</p>}
      {ctx.isAdmin && (
        <div className="sec-acts">
          <button type="button" className="btn-ghost sm" disabled={busy} onClick={() => make('daily')}>{busy ? '만드는 중…' : '지금 오늘 보고 만들기'}</button>
          <button type="button" className="btn-ghost sm" disabled={busy} onClick={() => make('weekly')}>주간 보고 만들기</button>
        </div>
      )}
    </section>
  )
}

/** AI 비서팀 — 직원별 개인비서 켜고 끄기 (대표) */
export function PersonalSwitches({ ctx }) {
  const on = (uid) => ctx.settings.personal?.[uid]?.on !== false
  const flip = async (m) => { await saveSettings({ personal: { [m.id]: { on: !on(m.id) } } }); ctx.say(`${m.name}님 개인비서를 ${on(m.id) ? '껐어요' : '켰어요'}`) }
  return (
    <section className="card sec-switch">
      <b>개인비서 — 직원별</b>
      <p className="muted small">매일 아침 브리핑에 '어제 한 일 · 오늘 일정·할 일 · 지금 수행할 것 · 다른 사람에게 알릴 것', 일요일 아침 주간 브리핑. 대표비서가 모두의 보고를 모아 대표에게, 알릴 것은 받는 사람에게 전달해요.</p>
      <div className="sec-people">
        {ctx.people.map((m) => (
          <label key={m.id} className="switch"><input type="checkbox" checked={on(m.id)} onChange={() => flip(m)} disabled={!ctx.isAdmin} /><span>{m.name}{m.tgChatId ? '' : ' · 텔레그램 미연결'}</span></label>
        ))}
      </div>
    </section>
  )
}
