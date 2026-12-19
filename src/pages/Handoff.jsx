import { handoffs } from '../../shared/handoff.js'
import { todayStr } from '../../shared/time.js'
import { editLead } from '../store.js'

const when = (at) => (at ? `${Number(at.slice(5, 7))}/${Number(at.slice(8, 10))} ${at.slice(11, 16)}` : '')

/** 영업부 전달 — 업무일지에서 잡은 미팅. 모두 같이 보고, 영업부는 '확인' 체크 */
export default function HandoffBoard({ ctx, compact }) {
  const list = handoffs(ctx.data.leads, ctx.people, todayStr())
  const shown = compact ? list.slice(0, 8) : list
  const ack = async (h) => {
    const l = ctx.data.leads.find((x) => x.id === h.leadId)
    if (!l) return
    const mineAssign = !l.salesId || l.salesId === ctx.user.id
    try {
      await editLead(l, { [`handoff.acks.${ctx.user.id}`]: new Date().toISOString(), ...(!l.salesId ? { salesId: ctx.user.id } : {}), ...(mineAssign ? { apptAck: true } : {}) })
      ctx.say(`${l.name} · 확인했어요${!l.salesId ? ' · 내가 미팅 담당이 됐어요' : ''}`)
    } catch { ctx.say('체크하지 못했어요') }
  }
  return (
    <section className="card ov-card ho">
      <h2 className="ov-h">📨 영업부 전달 <small className="muted">고객 카드·업무일지에서 잡은 미팅 · 영업부가 확인하면 체크</small></h2>
      {shown.length ? (
        <ul className="ho-list">
          {shown.map((h) => (
            <li key={h.leadId} className={h.done ? 'done' : ''}>
              <div className="ho-top">
                <button type="button" className="link" onClick={() => ctx.openLead(h.leadId)}><b>{h.leadName}</b></button>
                <span className="ho-at">📅 {when(h.at)}</span>
                <small className="muted">{h.byName} · {h.date ? `${Number(h.date.slice(5, 7))}/${Number(h.date.slice(8, 10))}` : ''} 일지</small>
              </div>
              {h.text && <p className="ho-text">{h.text}</p>}
              <div className="ho-acks">
                {h.acks.length ? h.acks.map((a) => (
                  a.id === ctx.user.id && !a.at
                    ? <button type="button" key={a.id} className="ho-ack me" onClick={() => ack(h)}>☐ {a.name} — 확인하기</button>
                    : <span key={a.id} className={`ho-ack ${a.at ? 'ok' : ''}`}>{a.at ? '✔' : '☐'} {a.name}{a.at ? ` ${when(a.at.slice(0, 16).replace(' ', 'T'))}` : ''}</span>
                )) : <span className="muted small">영업부 직원(영업·영업팀장)이 없어요 — 팀 관리에서 역할을 정해 주세요</span>}
                {h.salesId && <small className="muted">담당 {ctx.nameOf(h.salesId)}</small>}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">아직 전달된 미팅이 없어요. 고객 카드의 '미팅 예약'이나 업무일지 ① 고객의 '📅 미팅 잡기'로 미팅을 잡으면 여기에 올라와요.</p>}
    </section>
  )
}
