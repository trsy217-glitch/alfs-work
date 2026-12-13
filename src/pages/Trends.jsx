import { useEffect, useState } from 'react'
import { callAgent, saveSettings, watchSns, watchTrends } from '../store.js'
import { fmtAgo } from '../../shared/time.js'
import { Empty } from '../ui.jsx'

const n = (v) => Number(v || 0).toLocaleString('ko-KR')
const sign = (v) => (v > 0 ? `+${n(v)}` : v < 0 ? `−${n(-v)}` : '±0')
const dd = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`

/** 1 기획부 · 트렌드 데일리(매일 쌓임) + SNS 계정 지표 */
export default function Trends({ ctx }) {
  const [v, setV] = useState('trend')
  const [trends, setTrends] = useState([])
  const [sns, setSns] = useState([])
  const [pick, setPick] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => watchTrends(setTrends), [])
  useEffect(() => watchSns(setSns), [])
  const t = trends[pick]
  const run = async (action) => {
    setBusy(true); const r = await callAgent(action); setBusy(false)
    ctx.say(r.offline ? r.reason : r.error || r.reason || (action === 'trendNow' ? `트렌드 데일리를 만들었어요 · 키워드 ${r.keywords}개` : `SNS 계정 ${r.accounts}개를 받아왔어요`))
  }

  return (
    <div className="stack">
      <div className="page-h">
        <h1 className="h">트렌드 데일리 · SNS</h1>
        <span className="seg seg-sm">
          <button type="button" aria-pressed={v === 'trend'} onClick={() => setV('trend')}>트렌드 데일리</button>
          <button type="button" aria-pressed={v === 'sns'} onClick={() => setV('sns')}>SNS 계정 지표</button>
        </span>
      </div>

      {v === 'trend' && <>
        <div className="tr-days">
          {trends.slice(0, 14).map((x, i) => <button type="button" key={x.date} aria-pressed={i === pick} onClick={() => setPick(i)}>{dd(x.date)}</button>)}
          {ctx.isAdmin && <button type="button" className="btn-ghost sm" disabled={busy} onClick={() => run('trendNow')}>{busy ? '찾는 중…' : '지금 새로 찾기'}</button>}
        </div>
        {t ? (
          <article className="card tr-card">
            <div className="tr-h"><b>{t.date} 트렌드 데일리</b><span className="muted small">{fmtAgo(t.at)} · {t.engine}</span></div>
            {t.summary && <p className="tr-sum">{t.summary}</p>}
            <h4>이슈 키워드</h4>
            <ul className="tr-kw">{(t.keywords || []).map((k) => <li key={k.k}><b>{k.k}</b><span className="hot" aria-label={`인기 ${k.hot}/5`}>{'●'.repeat(k.hot)}<i>{'●'.repeat(5 - k.hot)}</i></span><small>{k.why}</small></li>)}</ul>
            {t.issues?.length > 0 && <><h4>지금 화제</h4><ul className="tr-list">{t.issues.map((x) => <li key={x}>{x}</li>)}</ul></>}
            {t.contents?.length > 0 && <><h4>알프스가 만들 콘텐츠</h4>
              <div className="tr-cts">{t.contents.map((c) => <div key={c.title} className="tr-ct"><span className="chip">{c.format}</span><b>{c.title}</b><p>“{c.hook}”</p><small className="muted">{c.angle}</small></div>)}</div></>}
            {t.forAlfs?.length > 0 && <><h4>오늘 기획부가 할 일</h4><ol className="tr-list">{t.forAlfs.map((x) => <li key={x}>{x}</li>)}</ol></>}
            {t.sources?.length > 0 && <details><summary className="muted small">참고한 곳 {t.sources.length}</summary><ul className="tr-src">{t.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.t || s.url}</a></li>)}</ul></details>}
            {(t.raw?.google?.length > 0 || t.raw?.youtube?.length > 0) && <details><summary className="muted small">원자료 (구글 트렌드 {t.raw.google?.length || 0} · 유튜브 인기 {t.raw.youtube?.length || 0})</summary>
              <p className="small muted">{(t.raw.google || []).map((g) => g.t).join(' · ')}</p>
              <p className="small muted">{(t.raw.youtube || []).map((y) => `${y.t} (${n(y.views)})`).join(' · ')}</p></details>}
          </article>
        ) : <Empty title="아직 트렌드 데일리가 없어요">매일 아침 8시 이후 트렌드 에이전트가 구글 트렌드·유튜브 인기 영상·SNS 검색을 분석해 여기에 쌓아요. (GEMINI_API_KEY 가 있으면 검색·분석까지, YOUTUBE_API_KEY 가 있으면 유튜브 인기 영상도)</Empty>}
      </>}

      {v === 'sns' && <Sns ctx={ctx} rows={sns} busy={busy} run={run} />}
    </div>
  )
}

function Sns({ ctx, rows, busy, run }) {
  const last = rows[0]
  const [edit, setEdit] = useState(false)
  return (
    <>
      <div className="tr-days">
        {last && <span className="muted small">{last.date} · {fmtAgo(last.at)} · {last.engine}</span>}
        {ctx.isAdmin && <><button type="button" className="btn-ghost sm" disabled={busy} onClick={() => run('snsNow')}>{busy ? '받는 중…' : '지금 받아오기'}</button><button type="button" className="link small" onClick={() => setEdit(!edit)}>계정 설정</button></>}
      </div>
      {edit && <SnsSettings ctx={ctx} onDone={() => setEdit(false)} />}
      {last ? <>
        {last.analysis && (
          <section className="card tr-card">
            <b>기획부 분석</b>
            <p className="tr-sum">{last.analysis.summary}</p>
            {last.analysis.best && <p className="small"><b>반응 좋은 게시물</b> {last.analysis.best}</p>}
            {last.analysis.next?.length > 0 && <><h4>다음 할 일</h4><ol className="tr-list">{last.analysis.next.map((x) => <li key={x}>{x}</li>)}</ol></>}
            {last.analysis.watch?.length > 0 && <><h4>주의</h4><ul className="tr-list">{last.analysis.watch.map((x) => <li key={x}>{x}</li>)}</ul></>}
          </section>
        )}
        <div className="sns-grid">
          {last.accounts.map((a) => (
            <article key={a.platform + a.id} className="card sns-acc">
              <div className="tr-h"><span className={`chip sns-${a.platform}`}>{a.platform === 'youtube' ? '유튜브' : '인스타그램'}</span><b>{a.name}</b></div>
              {a.error ? <p className="err small">{a.error}</p> : <>
                <dl className="sns-kpi">
                  <div><dt>{a.platform === 'youtube' ? '구독자' : '팔로워'}</dt><dd>{n(a.followers)}{a.delta && <small className={a.delta.followers >= 0 ? 'up' : 'down'}>{sign(a.delta.followers)}</small>}</dd></div>
                  <div><dt>게시물</dt><dd>{n(a.posts)}{a.delta?.posts ? <small className="up">{sign(a.delta.posts)}</small> : null}</dd></div>
                  {a.views != null && <div><dt>총 조회수</dt><dd>{n(a.views)}{a.delta?.views ? <small className="up">{sign(a.delta.views)}</small> : null}</dd></div>}
                </dl>
                <ul className="sns-recent">{(a.recent || []).map((p) => <li key={p.url}><a href={p.url} target="_blank" rel="noopener noreferrer">{p.title || '(제목 없음)'}</a><small>{p.views != null ? `조회 ${n(p.views)} · ` : ''}좋아요 {n(p.likes)} · 댓글 {n(p.comments)}</small></li>)}</ul>
              </>}
            </article>
          ))}
        </div>
      </> : <Empty title="아직 SNS 지표가 없어요">{ctx.isAdmin ? "'계정 설정'에서 유튜브 채널과 인스타그램 계정을 넣으면 매일 아침 지표를 모으고 분석해요." : '대표가 계정을 연결하면 매일 아침 지표가 쌓여요.'}</Empty>}
    </>
  )
}

/** 계정 목록은 설정에 (ID 만), 토큰은 Vercel 환경 변수 */
function SnsSettings({ ctx, onDone }) {
  const cur = ctx.settings.sns || {}
  const [yt, setYt] = useState((cur.youtube || []).map((a) => `${a.name || ''} | ${a.id}`).join('\n'))
  const [ig, setIg] = useState((cur.instagram || []).map((a) => `${a.name || ''} | ${a.id}`).join('\n'))
  const parse = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 10).map((l) => { const [a, b] = l.includes('|') ? l.split('|').map((x) => x.trim()) : ['', l]; return { name: a, id: b } }).filter((a) => a.id)
  const save = async () => { await saveSettings({ sns: { youtube: parse(yt), instagram: parse(ig) } }); ctx.say('SNS 계정을 저장했어요'); onDone() }
  return (
    <section className="card tr-card">
      <b>SNS 계정 설정 <small className="muted">(한 줄에 하나 · 이름 | ID)</small></b>
      <label className="field"><span>유튜브 채널 — 채널 ID(UC…) 또는 @핸들 · Vercel 에 YOUTUBE_API_KEY 필요</span><textarea className="inp memo" rows={2} value={yt} onChange={(e) => setYt(e.target.value)} placeholder="알프스 공식 | @alfs_official" /></label>
      <label className="field"><span>인스타그램 — 비즈니스/크리에이터 계정의 IG 사용자 ID(숫자) · Vercel 에 IG_ACCESS_TOKEN 필요</span><textarea className="inp memo" rows={2} value={ig} onChange={(e) => setIg(e.target.value)} placeholder="오륜미네랄 | 17841400000000000" /></label>
      <div className="row-end"><button type="button" className="btn-primary" onClick={save}>저장</button></div>
    </section>
  )
}
