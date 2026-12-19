// POST /api/app — 앱 화면에서 부르는 에이전트 (로그인한 팀원만)
//   status · receipt · prep · after-meeting · draft · notify · weekSheet · bookSheet
//   brainAsk · brainLearn · brainSync (알파 Brain) · job · jobKeep · jobNotify (업무 배정)
//   customerSheet (고객 리스트 3탭 → 구글 시트) · journalSheet (업무일지 → 개인 구글 시트) · fairy (알프스 요정) · secretaryNow · trendNow · snsNow
import { adminReady, db, iso, verifyUser, getSettings, agentOn, logRun } from './_lib/admin.js'
import { hasClaude, hasGemini } from './_lib/ai.js'
import { hasTelegram, send } from './_lib/tg.js'
import { hasSheet, sendWeekToSheet, hasBookSheet, sendBookToSheet, hasJournalSheet, sendJournalsToSheet, hasCustomerSheet, sendCustomersToSheet } from './_lib/sheet.js'
import { list } from './_lib/admin.js'
import { mondayOf } from '../shared/report.js'
import { kst } from '../shared/time.js'
import { askBrain, syncBrain, runJob, keepJob } from './_lib/brain.js'
import { runSecretaries } from './_lib/personal.js'
import { runTrends, runSns } from './_lib/trends.js'
import { ask, hasAI } from './_lib/ai.js'
import { FAIRY_KNOWLEDGE } from '../shared/fairy.js'
import { AD_GUIDE } from '../shared/adRules.js'
import { pushOn } from './_lib/admin.js'
import { esc, appUrl } from './_lib/tg.js'
import { readReceipt, prepFor, draftContent, notifyBooking, notifyAck, notifyContent, askApproval } from './_lib/agents.js'
import { journalItems, journalRow } from '../shared/journal.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'POST만 받습니다.' }) }
  if (!adminReady()) return res.status(501).json({ error: '서버 설정(FIREBASE_SERVICE_ACCOUNT)이 아직 없어요. README의 연결 순서를 따라 주세요.' })
  const who = await verifyUser(req).catch((e) => ({ fail: `로그인 확인 중 오류: ${String(e?.message || e).slice(0, 120)}` }))
  if (!who?.uid) return res.status(401).json({ error: who?.fail || '로그인이 필요해요.' })
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
  const settings = await getSettings()
  const off = (k) => !agentOn(settings, k) && res.status(409).json({ error: '대표가 이 에이전트를 꺼 두었어요.' })

  try {
    switch (body.action) {
      case 'status': {
        const c = await db().collection('system').doc('cron').get()
        return res.json({ claude: hasClaude(), gemini: hasGemini(), telegram: hasTelegram(), sheet: hasSheet(), bookSheet: hasBookSheet(), journalSheet: hasJournalSheet(), customerSheet: hasCustomerSheet(), cronAt: c.exists ? c.data().lastRun : null })
      }
      case 'receipt': {
        if (off('finance')) return
        const m = String(body.image || '').match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/)
        if (!m) return res.status(400).json({ error: '영수증 사진이 필요해요.' })
        if (m[2].length > 3_000_000) return res.status(413).json({ error: '사진이 너무 커요.' })
        const r = await readReceipt({ mime: m[1], data: m[2] })
        await logRun('finance', `영수증 읽기 · ${r.amount ? `${r.amount.toLocaleString('ko-KR')}원` : '금액 못 읽음'}`, `${who.member.name} · 앱에서 올림${r.store ? ` · ${r.store}` : ''}`, { engine: r.engine, by: who.uid })
        return res.json(r)
      }
      case 'prep':
      case 'after-meeting': {
        if (off('sales')) return
        const s = await db().collection('leads').doc(String(body.leadId || '')).get()
        if (!s.exists) return res.status(404).json({ error: '고객을 찾지 못했어요.' })
        // 미팅·상담기록이 저장되면 이 고객을 바로 다시 학습 (실패해도 미팅 준비는 계속)
        if (body.action === 'after-meeting') await syncBrain({ leadIds: [s.id] }).catch((e) => console.error('brain', e.message))
        if (body.action === 'after-meeting' && !s.data().appt) return res.json({ ok: true, skipped: true })
        const l = await prepFor(s.id)
        return res.json({ ok: true, prep: l.prep })
      }
      case 'draft': {
        if (off('marketing')) return
        const topic = String(body.topic || '').slice(0, 200)
        if (!topic) return res.status(400).json({ error: '주제를 적어 주세요.' })
        const r = await draftContent(topic, body.channel)
        await logRun('marketing', `초안 · ${r.title}`, `${who.member.name} 요청 · ${r.issues.length ? `고칠 표현 ${r.issues.map((i) => i.word).join(', ')}` : '광고 기준 검사 통과'}`, { engine: r.engine, by: who.uid })
        return res.json(r)
      }
      case 'notify': {
        const k = body.kind
        if (k === 'test') {
          if (!who.member.tgChatId) return res.json({ ok: false, reason: '텔레그램이 연결되지 않았어요.' })
          const r = await send(who.member.tgChatId, `✓ ${who.member.name}님, 알프스 워크 알림이 잘 연결됐어요.`)
          return res.json({ ok: !!r.ok, reason: r.description })
        }
        if (k === 'booking') return res.json({ ok: await notifyBooking(String(body.leadId)) })
        if (k === 'ack') return res.json({ ok: await notifyAck(String(body.leadId), who.uid) })
        if (k === 'content') return res.json({ ok: await notifyContent(String(body.title || '').slice(0, 100)) })
        if (k === 'expense') {
          const s = await db().collection('expenses').doc(String(body.id)).get()
          if (!s.exists || s.data().uid !== who.uid || s.data().status !== 'pending') return res.json({ ok: false })
          const sentNow = await askApproval({ id: s.id, ...s.data() }, who.member)
          return res.json({ ok: sentNow !== false })
        }
        return res.status(400).json({ error: '알 수 없는 알림' })
      }
      case 'weekSheet': {
        // 주간 고객 리포트 → 구글 시트 (대표만)
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 보낼 수 있어요.' })
        const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.week || '')) ? body.week : kst().date
        const mon = mondayOf(day)
        const r = await sendWeekToSheet(mon, who.member.name)
        if (r.ok) {
          await db().collection('system').doc('reportSheet').set({ [mon]: { at: new Date().toISOString(), by: who.member.name, rows: r.rows } }, { merge: true })
          await logRun('secretary', `주간 고객 리포트 → 구글 시트 · ${r.summary.label}`, `발굴 ${r.summary.scouted} · 통화 ${r.summary.calls} · 미팅 예약 ${r.summary.booked} · 미팅 ${r.summary.met} · 계약 ${r.summary.won} · 기록 ${r.rows}줄`, { engine: '규칙', by: who.uid })
        }
        return res.json(r)
      }
      case 'bookSheet': {
        // 미네랄 재고·매출매입 → 구글 시트. 팀원이 재고를 적을 때마다 앱이 불러 그 달을 다시 씀 (내용은 서버가 Firestore 에서 직접 읽음)
        const month = /^\d{4}-\d{2}$/.test(String(body.month || '')) ? body.month : kst().date.slice(0, 7)
        const r = await sendBookToSheet(month, who.member.name)
        if (!r.ok && who.member.role !== 'admin') return res.json({ ok: false }) // 팀원 화면엔 설정 안내를 보이지 않음
        return res.json(r)
      }
      case 'customerSheet': {
        // 고객 리스트(TM명단 · 영업·예비샵 · 파트너샵) → 구글 시트. 대표·팀장만 (전체 명단이라)
        if (!['admin', 'lead'].includes(who.member.role)) return res.status(403).json({ error: '대표·팀장만 보낼 수 있어요.' })
        return res.json(await sendCustomersToSheet(who.member.name))
      }
      case 'journalSheet': {
        // 업무일지 → 구글 시트 (직원별 탭). 본인 것만, 대표는 모두
        const d = db()
        const admin = who.member.role === 'admin'
        let rows
        if (Array.isArray(body.ids) && body.ids.length) {
          rows = (await Promise.all(body.ids.slice(0, 60).map((id) => d.collection('journals').doc(String(id)).get()))).filter((x) => x.exists).map((x) => ({ id: x.id, ...x.data() }))
        } else {
          const from = String(body.from || '0000'), to = String(body.to || '9999')
          const q = admin && !body.uid ? d.collection('journals') : d.collection('journals').where('uid', '==', admin ? String(body.uid) : who.uid)
          rows = list(await q.get()).filter((j) => j.date >= from && j.date <= to)
        }
        if (!admin) rows = rows.filter((j) => j.uid === who.uid)
        return res.json(await sendJournalsToSheet(rows, who.member.name))
      }
      case 'fairy': {
        // 알프스 요정 — 파트너샵 안내 (시스템·제품·알프스 워크 사용)
        if (off('fairy')) return
        const q = String(body.q || '').trim().slice(0, 500)
        if (!q) return res.status(400).json({ error: '물어볼 내용을 적어 주세요.' })
        if (!hasAI()) return res.json({ answer: '아직 AI 엔진이 연결되지 않았어요. 담당 매니저나 010-9190-0906 으로 문의해 주세요.', engine: '없음' })
        const hist = (Array.isArray(body.history) ? body.history : []).slice(-6).map((h) => `${h.me ? '질문' : '요정'}: ${String(h.text || '').slice(0, 400)}`).join('\n')
        const prompt = `당신은 알프스의 파트너샵 전용 AI 비서 '알프스 요정'입니다. 파트너샵 원장님·직원에게 파트너샵 시스템, 오륜미네랄 제품, 알프스 워크 사용법을 친절하고 짧게(5문장 이내) 안내합니다.
아래 지식에 있는 내용만 말하고, 없는 내용(공급가·수수료·계약 조건·의학적 효과 등)은 지어내지 말고 '담당 매니저에게 확인해 드릴게요'라고 안내하세요.
건강 효능·질병 관련 질문에는 일반식품이라 효능을 말할 수 없다고 정중히 답하세요.

[지식]
${FAIRY_KNOWLEDGE}

${hist ? `[이전 대화]\n${hist}\n` : ''}질문: ${q}
${AD_GUIDE}`
        const r = await ask('prep', { text: prompt, maxTokens: 600 })
        await logRun('fairy', `알프스 요정 · ${q.slice(0, 50)}`, r.text.slice(0, 500), { engine: r.engine, by: who.uid })
        return res.json({ answer: r.text.replace(/\*\*/g, '').trim(), engine: r.engine })
      }
      case 'secretaryNow': {
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 지금 만들 수 있어요.' })
        const r = await runSecretaries(kst(), { kind: body.kind === 'weekly' ? 'weekly' : 'daily', settings })
        return res.json({ ok: true, n: r.reports.length })
      }
      case 'trendNow': {
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 지금 돌릴 수 있어요.' })
        const r = await runTrends(kst())
        return res.json({ ok: true, keywords: r.keywords.length, engine: r.engine })
      }
      case 'snsNow': {
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 지금 돌릴 수 있어요.' })
        const r = await runSns(kst(), settings)
        return res.json(r ? { ok: true, accounts: r.accounts.length } : { ok: false, reason: '설정에 SNS 계정이 없어요.' })
      }
      case 'brainAsk': {
        const q = String(body.q || '').trim().slice(0, 500)
        if (!q) return res.status(400).json({ error: '물어볼 내용을 적어 주세요.' })
        const r = await askBrain(q, { leadId: body.leadId ? String(body.leadId) : null, who: who.member })
        await logRun('secretary', `질문 · ${q.slice(0, 60)}`, r.answer.slice(0, 600), { engine: r.engine, by: who.uid, leadId: body.leadId || null })
        return res.json(r)
      }
      case 'brainLearn': {
        const r = await syncBrain({ leadIds: [String(body.leadId || '')] })
        return res.json({ ok: true, ...r })
      }
      case 'journalSave': {
        // 대표가 팀원 업무일지를 고침 (본인 일지는 앱이 Firestore 에 직접 씀)
        // ① 고객에서 빠진(②로 옮김·삭제) 항목이 남긴 '업무일지 · …' 기록 사본(activity)도 함께 정리
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 할 수 있어요.' })
        const d = db()
        const uid = String(body.uid || ''), date = String(body.date || '')
        if (!uid || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(body.items)) return res.status(400).json({ error: 'uid · date · items 가 필요해요.' })
        const ref = d.collection('journals').doc(`${uid}_${date}`)
        const s = await ref.get()
        if (!s.exists) return res.status(404).json({ error: '업무일지를 찾지 못했어요.' })
        const old = { id: s.id, ...s.data() }
        const m = await d.collection('members').doc(uid).get()
        const name = old.name || (m.exists ? m.data().name : '') || ''
        const next = journalRow({ uid, name, date, items: body.items })
        await ref.set({ ...next, at: old.at || iso(), updatedAt: iso(), editedBy: who.uid }, { merge: true })
        const remain = new Set(next.items.filter((i) => i.sec === 'lead' && i.leadId).map((i) => `${i.leadId}|${i.text}`))
        let removedActivity = 0
        for (const it of journalItems(old).filter((i) => i.sec === 'lead' && i.leadId && !remain.has(`${i.leadId}|${i.text}`))) {
          const want = `업무일지 · ${String(it.text || '').trim()}`.slice(0, 140)
          const acts = list(await d.collection('activity').where('leadId', '==', it.leadId).get()).filter((a) => a.by === uid && a.type === 'note' && a.text === want)
          for (const a of acts) { await d.collection('activity').doc(a.id).delete(); removedActivity++ }
        }
        return res.json({ ok: true, items: next.items.length, removedActivity })
      }
      case 'brainSync': {
        if (who.member.role !== 'admin') return res.status(403).json({ error: '대표만 전체 학습을 돌릴 수 있어요.' })
        const r = await syncBrain({ max: 40 })
        await logRun('secretary', `Brain 학습 · 고객 ${r.leads}곳 · 새 지식 ${r.added}건`, `프로필 다시 학습 ${r.learned}곳`, { engine: '규칙', by: who.uid })
        return res.json({ ok: true, ...r })
      }
      case 'job': {
        const j = await db().collection('jobs').doc(String(body.id || '')).get()
        if (!j.exists) return res.status(404).json({ error: '맡긴 일을 찾지 못했어요.' })
        const agent = String(j.data().to || '').slice(3)
        if (agent && agent !== 'auto' && off(agent)) return
        const r = await runJob(j.id, who.member)
        return res.json({ ok: true, status: r.status, agent: r.agent })
      }
      case 'jobKeep': return res.json({ ok: await keepJob(String(body.id || '')) })
      case 'jobNotify': {
        // 팀원에게 맡긴 일 — 수시 알림을 켜 두었으면 바로 텔레그램, 아니면 아침·저녁 브리핑에 들어감
        const j = await db().collection('jobs').doc(String(body.id || '')).get()
        if (!j.exists || j.data().by !== who.uid) return res.json({ ok: false })
        if (!pushOn(settings)) return res.json({ ok: true, later: true })
        const to = await db().collection('members').doc(String(j.data().to)).get()
        if (!to.exists || !to.data().tgChatId) return res.json({ ok: false, reason: '받는 사람이 텔레그램을 연결하지 않았어요.' })
        const r = await send(to.data().tgChatId, `<b>새 업무</b> · ${esc(who.member.name)}님이 맡겼어요\n${esc(j.data().title)}${j.data().due ? `\n기한 ${esc(j.data().due)}` : ''}`, [[{ text: '앱에서 보기', url: appUrl('hq') }]])
        return res.json({ ok: !!r.ok })
      }
      default:
        return res.status(400).json({ error: '알 수 없는 요청' })
    }
  } catch (e) {
    console.error('app', body.action, e)
    if (e.code === 'no-ai') return res.status(501).json({ error: 'AI 엔진 키(ANTHROPIC_API_KEY 또는 GEMINI_API_KEY)가 아직 없어요.' })
    return res.status(502).json({ error: '에이전트가 일을 마치지 못했어요. 잠시 후 다시 눌러 주세요.' })
  }
}
