// 기획부 에이전트 — ① 트렌드 데일리  ② SNS 계정 지표 감시·분석 (마케팅은 Gemini 만: 대표 결정 2026-11-02)
//
// ① trends/{날짜}  { date, at, summary, keywords:[{k, why, hot}], issues:[], contents:[{title, format, hook, angle}], forAlfs:[], sources:[{t,url}], raw, engine }
//    재료: 구글 트렌드 한국 일별 급상승(RSS, 키 없음) · 유튜브 한국 인기 영상(YOUTUBE_API_KEY 있을 때) · Gemini + 구글 검색(GEMINI_API_KEY 있을 때)
// ② sns/{날짜}     { date, at, accounts:[{ platform, name, id, followers, posts, views, recent:[…], delta }], analysis:{ summary, next:[] }, engine }
//    계정은 설정(settings.sns)에 이름·ID 만 — 토큰은 환경 변수:
//      YOUTUBE_API_KEY            유튜브 채널(구독자·조회수·최근 영상)
//      IG_ACCESS_TOKEN            인스타그램 비즈니스/크리에이터 계정 (메타 그래프 API 장기 토큰)
// 앱에 쌓기만 하고 텔레그램으로 먼저 보내지는 않아요 (하루 2번 브리핑 원칙).
import { db, iso, logRun } from './admin.js'
import { hasGemini, pickJson } from './ai.js'
import { AD_GUIDE } from '../../shared/adRules.js'
import { addDays } from '../../shared/time.js'

const GM = () => process.env.GEMINI_SEARCH_MODEL || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
const strip = (s) => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim()

/** 구글 트렌드 한국 급상승 검색어 (RSS) */
export async function googleTrendsKR() {
  try {
    const r = await fetch('https://trends.google.com/trending/rss?geo=KR', { headers: { 'user-agent': 'Mozilla/5.0 alfs-work' } })
    if (!r.ok) return []
    const x = await r.text()
    return [...x.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map((m) => ({
      t: strip((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1]),
      traffic: strip((m[1].match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/) || [])[1]),
      news: strip((m[1].match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/) || [])[1]),
    })).filter((i) => i.t)
  } catch { return [] }
}

/** 유튜브 한국 인기 영상 */
export async function youtubeHotKR() {
  if (!process.env.YOUTUBE_API_KEY) return []
  try {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&chart=mostPopular&regionCode=KR&maxResults=20&key=${process.env.YOUTUBE_API_KEY}`)
    if (!r.ok) return []
    const j = await r.json()
    return (j.items || []).map((v) => ({ t: v.snippet?.title, ch: v.snippet?.channelTitle, views: Number(v.statistics?.viewCount || 0), tags: (v.snippet?.tags || []).slice(0, 5) }))
  } catch { return [] }
}

/** Gemini + 구글 검색으로 오늘 SNS 트렌드 찾고 분석 → JSON */
async function geminiSearch(prompt) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GM()}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.4, maxOutputTokens: 2000 } }),
  })
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 160)}`)
  const j = await r.json()
  const c = j.candidates?.[0]
  const text = (c?.content?.parts || []).map((p) => p.text || '').join('')
  const sources = (c?.groundingMetadata?.groundingChunks || []).map((g) => ({ t: g.web?.title || '', url: g.web?.uri || '' })).filter((s) => s.url).slice(0, 12)
  return { text, sources }
}

export async function runTrends(now) {
  const [google, youtube] = await Promise.all([googleTrendsKR(), youtubeHotKR()])
  let out = { summary: '', keywords: [], issues: [], contents: [], forAlfs: [] }, sources = [], engine = '규칙 (AI 없음)'
  if (hasGemini()) {
    const prompt = `오늘은 ${now.date} 입니다. 한국 인스타그램(릴스)·유튜브(쇼츠)·네이버·틱톡에서 지금 뜨는 트렌드를 구글 검색으로 찾아 분석하세요.
알프스는 '오륜미네랄'(뽕잎·누에 바이오 미네랄 액상, 물에 타서 마시는 건강식품)을 카페·필라테스·피부샵 같은 매장에 파는 회사입니다.
참고 — 구글 트렌드 한국 급상승: ${google.slice(0, 12).map((g) => g.t).join(', ') || '(없음)'}
참고 — 유튜브 한국 인기 영상: ${youtube.slice(0, 10).map((v) => v.t).join(' / ') || '(없음)'}

아래 JSON 하나만 답하세요 (설명 문장 없이):
{"summary": 오늘 SNS 분위기 2문장,
 "keywords": [{"k": 이슈 키워드, "why": 왜 뜨는지 한 줄, "hot": 1~5}] 6~10개,
 "issues": [지금 화제인 이슈 한 줄] 3~5개,
 "contents": [{"title": 알프스가 만들 콘텐츠 제목, "format": "릴스|쇼츠|블로그|카드뉴스", "hook": 첫 3초 문장, "angle": 트렌드와 연결 방법}] 3~5개,
 "forAlfs": [오늘 기획부가 할 일 한 줄] 3개}
${AD_GUIDE}`
    try {
      const r = await geminiSearch(prompt)
      out = { ...out, ...(pickJson(r.text) || {}) }
      sources = r.sources
      engine = `Gemini + 구글 검색 (${GM()})`
    } catch (e) { console.error('trend gemini', e.message); engine = `규칙 (Gemini 실패: ${String(e.message).slice(0, 60)})` }
  }
  if (!out.keywords?.length) {
    out.keywords = [...google.slice(0, 8).map((g) => ({ k: g.t, why: g.news || `검색량 ${g.traffic || '급상승'}`, hot: 3 })), ...youtube.slice(0, 4).map((v) => ({ k: v.t.slice(0, 40), why: `유튜브 인기 · ${v.ch}`, hot: 3 }))]
    out.summary ||= '오늘 한국 급상승 검색어와 유튜브 인기 영상이에요. (AI 분석은 GEMINI_API_KEY 가 있을 때 붙어요)'
  }
  const s = (v, n) => String(v || '').slice(0, n)
  const row = {
    date: now.date, at: iso(), engine,
    summary: s(out.summary, 500),
    keywords: (out.keywords || []).slice(0, 12).map((k) => ({ k: s(k.k, 60), why: s(k.why, 140), hot: Math.max(1, Math.min(5, Number(k.hot) || 3)) })),
    issues: (out.issues || []).slice(0, 6).map((x) => s(x, 160)),
    contents: (out.contents || []).slice(0, 6).map((c) => ({ title: s(c.title, 80), format: s(c.format, 20), hook: s(c.hook, 120), angle: s(c.angle, 160) })),
    forAlfs: (out.forAlfs || []).slice(0, 5).map((x) => s(x, 160)),
    sources, raw: { google: google.slice(0, 20), youtube: youtube.slice(0, 15).map((v) => ({ t: v.t, ch: v.ch, views: v.views })) },
  }
  await db().collection('trends').doc(now.date).set(row)
  await logRun('trend', `트렌드 데일리 · 키워드 ${row.keywords.length}개`, row.keywords.map((k) => k.k).join(' · '), { engine, day: now.date })
  return row
}

/* ── SNS 계정 지표 ── */
async function ytChannel(a) {
  if (!process.env.YOUTUBE_API_KEY || !a.id) return null
  const key = process.env.YOUTUBE_API_KEY
  const q = a.id.startsWith('@') ? `forHandle=${encodeURIComponent(a.id)}` : `id=${encodeURIComponent(a.id)}`
  const c = await (await fetch(`https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&${q}&key=${key}`)).json()
  const ch = c.items?.[0]; if (!ch) return { platform: 'youtube', name: a.name || a.id, id: a.id, error: '채널을 찾지 못했어요' }
  const up = ch.contentDetails?.relatedPlaylists?.uploads
  let recent = []
  if (up) {
    const pl = await (await fetch(`https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=6&playlistId=${up}&key=${key}`)).json()
    const ids = (pl.items || []).map((i) => i.contentDetails?.videoId).filter(Boolean).join(',')
    if (ids) {
      const vs = await (await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${ids}&key=${key}`)).json()
      recent = (vs.items || []).map((v) => ({ title: v.snippet?.title, at: v.snippet?.publishedAt, views: Number(v.statistics?.viewCount || 0), likes: Number(v.statistics?.likeCount || 0), comments: Number(v.statistics?.commentCount || 0), url: `https://youtu.be/${v.id}` }))
    }
  }
  return { platform: 'youtube', name: a.name || ch.snippet?.title, id: a.id, followers: Number(ch.statistics?.subscriberCount || 0), posts: Number(ch.statistics?.videoCount || 0), views: Number(ch.statistics?.viewCount || 0), recent }
}
async function igAccount(a) {
  if (!process.env.IG_ACCESS_TOKEN || !a.id) return null
  const f = 'username,followers_count,media_count,media.limit(6){caption,like_count,comments_count,timestamp,media_type,permalink}'
  const j = await (await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(a.id)}?fields=${encodeURIComponent(f)}&access_token=${process.env.IG_ACCESS_TOKEN}`)).json()
  if (j.error) return { platform: 'instagram', name: a.name || a.id, id: a.id, error: String(j.error.message || '불러오지 못함').slice(0, 120) }
  return {
    platform: 'instagram', name: a.name || `@${j.username}`, id: a.id, followers: Number(j.followers_count || 0), posts: Number(j.media_count || 0),
    recent: (j.media?.data || []).map((m) => ({ title: String(m.caption || '').slice(0, 60), at: m.timestamp, likes: Number(m.like_count || 0), comments: Number(m.comments_count || 0), type: m.media_type, url: m.permalink })),
  }
}

export async function runSns(now, settings = {}) {
  const list = [...(settings.sns?.youtube || []).map((a) => ['yt', a]), ...(settings.sns?.instagram || []).map((a) => ['ig', a])]
  if (!list.length) return null
  const accounts = []
  for (const [p, a] of list) {
    try { const r = p === 'yt' ? await ytChannel(a) : await igAccount(a); if (r) accounts.push(r) } catch (e) { accounts.push({ platform: p === 'yt' ? 'youtube' : 'instagram', name: a.name || a.id, id: a.id, error: String(e.message).slice(0, 120) }) }
  }
  if (!accounts.length) return null
  // 어제와 비교
  const prev = (await db().collection('sns').doc(addDays(now.date, -1)).get()).data()
  for (const a of accounts) {
    const p = prev?.accounts?.find((x) => x.platform === a.platform && x.id === a.id)
    if (p && !a.error) a.delta = { followers: (a.followers || 0) - (p.followers || 0), posts: (a.posts || 0) - (p.posts || 0), views: (a.views || 0) - (p.views || 0) }
  }
  let analysis = null, engine = '규칙'
  if (hasGemini()) {
    try {
      const { text } = await geminiSearch(`알프스(오륜미네랄 건강식품 유통) 기획부 SNS 담당자입니다. 아래 계정별 지표(어제 대비 변화 포함)와 최근 게시물 반응을 분석하고, 다음 할 일을 정하세요.
${JSON.stringify(accounts).slice(0, 6000)}
JSON 하나만: {"summary": 2~3문장, "best": 반응 가장 좋은 게시물과 이유 한 줄, "next": [다음 할 일 한 줄] 3~5개, "watch": [주의할 점] 0~3개}
${AD_GUIDE}`)
      analysis = pickJson(text); engine = `Gemini (${GM()})`
    } catch (e) { console.error('sns gemini', e.message) }
  }
  analysis ||= { summary: accounts.map((a) => a.error ? `${a.name}: ${a.error}` : `${a.name} 팔로워 ${a.followers}${a.delta ? ` (${a.delta.followers >= 0 ? '+' : ''}${a.delta.followers})` : ''}`).join(' · '), next: [] }
  const row = { date: now.date, at: iso(), accounts, analysis, engine }
  await db().collection('sns').doc(now.date).set(row)
  await logRun('marketing', `SNS 계정 지표 · ${accounts.length}개`, analysis.summary || '', { engine, day: now.date })
  return row
}
