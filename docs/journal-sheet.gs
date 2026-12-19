/**
 * 알프스 워크 · 업무일지 → 구글 시트 (Apps Script) — v2
 *
 * 탭
 *   1. 이소영 업무일지 · 2. 이자원 업무일지 · 3. 황은경 업무일지 · 4. 김현수 업무일지  (직원마다 한 탭, 새 직원은 5번부터)
 *     한 줄 = 일지 한 항목:  날짜 · 구분 · 분류 · 고객 · 내용 · 상태 · 일정 · 참고사항 · 코멘트
 *       구분  ① 고객(파랑) · ② 주요업무(초록) · ③ 공유·특이(노랑) · ④ 내일 예정(보라) — 줄마다 색으로 구분
 *       상태  진행중 / 완료 / 예정 / 공유 — 칸을 눌러 고를 수 있어요 (완료는 초록, 진행중은 주황)
 *       참고사항 · 코멘트 — 시트에서 직접 적으세요. 다른 사람도 '코멘트' 칸에 적거나, 칸을 오른쪽 클릭 → 댓글을 달 수 있어요.
 *       앱에서 일지를 다시 저장해도 시트에서 고친 상태·참고사항·코멘트는 지워지지 않아요.
 *     최근 날짜가 맨 위. 머리줄 필터로 구분·분류·고객·상태별로 골라 볼 수 있어요.
 *   0. 분류별 요약 · 0. 고객별 업무
 * 앱에서 일지를 저장하면 바로 그 사람 탭에 쌓여요. '업무일지 → 구글 시트로 보내기'로 지난 일지를 한꺼번에 다시 보낼 수도 있어요.
 *
 * ── 처음 한 번 ──
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 업무일지').
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꾼 뒤 저장(💾).
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) 함수 고르는 칸에서 'setup' → [▶ 실행] → 권한 허용  ('알프스' 메뉴도 생김)
 * 4) [배포] → [새 배포] → 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포
 * 5) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      JOURNAL_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      JOURNAL_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 6) 앱 '업무일지 → 구글 시트로 보내기'(대표, 전체 직원 · 전체) → 직원마다 탭이 생기고 지난 일지가 채워져요.
 * 코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전: 새 버전 → 배포 (주소는 그대로).
 * 예전 '업무일지_이름' 탭은 지우지 않고 '(이전)' 을 붙여 숨겨 둡니다.
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

const HEAD = ['날짜', '구분', '분류', '고객', '내용', '상태', '일정', '참고사항', '코멘트', 'ID'];
const LEAD_NAME = '0. 고객별 업무';
const SUM_NAME = '0. 분류별 요약';
const SUM_HEAD = ['이름', '월', '일지 쓴 날', '영업 (통화·미팅) (영업부)', '예비샵 (영업부)', '파트너샵 관리 (영업부)', '마케팅·콘텐츠 (기획부)', '재고·출고·택배 (운영관리)', '매출·정산·비용 (운영관리)', '회의·교육 (공통)', '행정·기타 (공통)', '합계', '공유·이슈 건수'];
const SEC_COLOR = { '① 고객': '#DBEAFE', '② 주요업무': '#DCFCE7', '③ 공유·특이': '#FEF3C7', '④ 내일 예정': '#EDE9FE' };
const STATUS = ['진행중', '완료', '예정', '공유'];
// 열 번호 (1부터)
const C = { date: 1, sec: 2, cat: 3, lead: 4, text: 5, status: 6, at: 7, note: 8, comment: 9, id: 10 };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('알프스').addItem('탭 만들기·정리 (setup)', 'setup').addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  writeSummary(ss, SUM_HEAD, null);
  ['1. 이소영 업무일지', '2. 이자원 업무일지', '3. 황은경 업무일지', '4. 김현수 업무일지'].forEach(function (n) { dress(personTab(ss, n, null)); });
  order(ss, null);
  const blank = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

function doPost(e) {
  const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (d.secret !== SECRET) return out('no');
  if (d.ping) return out('pong');
  if (d.v !== 2 || !d.people || !d.tabs) return out('bad');
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const ids = {};
    (d.ids || []).forEach(function (id) { ids[id] = true; });
    d.tabs.forEach(function (t) {
      const sh = personTab(ss, t.tab, t.old);
      const rows = d.people[t.tab] || [];
      const keep = removeIds(sh, ids);           // 시트에서 고친 상태·참고사항·코멘트
      if (rows.length) {
        const vals = rows.map(function (r) {
          const k = keep[itemKey(r[C.id - 1])];
          if (k) {
            if (k.status === '완료') r[C.status - 1] = '완료';   // 시트에서 완료로 바꾼 건 그대로
            if (!r[C.note - 1] && k.note) r[C.note - 1] = k.note;
            if (k.comment) r[C.comment - 1] = k.comment;
          }
          return r;
        });
        sh.getRange(sh.getLastRow() + 1, 1, vals.length, HEAD.length).setValues(vals);
      }
      dress(sh);
    });
    if (d.summary) writeSummary(ss, d.summary.head, d.summary.rows);
    if (d.byLead) writeTable(ss, LEAD_NAME, d.byLead.head, d.byLead.rows, '#0F766E');
    order(ss, d.tabs);
    return out('ok');
  } finally { lock.releaseLock(); }
}

/** 직원 탭 — 예전 '업무일지_이름' 탭은 '(이전)'을 붙여 숨김 (지우지 않음) */
function personTab(ss, name, old) {
  let sh = ss.getSheetByName(name);
  if (!sh) {
    const prev = old && ss.getSheetByName(old);
    if (prev) { prev.setName(('(이전) ' + old).slice(0, 99)); prev.hideSheet(); }
    sh = ss.insertSheet(name);
  }
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]);
  sh.getRange(1, C.date, sh.getMaxRows(), 1).setNumberFormat('@');   // 날짜를 글자로 (정렬·비교가 어긋나지 않게)
  return sh;
}
/** "일지ID#순번#항목ID" → "일지ID#항목ID" (순번이 바뀌어도 같은 항목) */
function itemKey(id) {
  const p = String(id || '').split('#');
  return p.length >= 3 ? p[0] + '#' + p[2] : String(id || '');
}
/** 다시 보낼 일지의 줄을 지우고, 지우기 전 시트에서 적은 값을 돌려줌 */
function removeIds(sh, ids) {
  const keep = {};
  const n = sh.getLastRow();
  if (n < 2) return keep;
  if (sh.getFilter()) sh.getFilter().remove();
  const v = sh.getRange(2, 1, n - 1, HEAD.length).getValues();
  for (let i = v.length - 1; i >= 0; i--) {
    const id = String(v[i][C.id - 1] || '');
    if (!ids[id.split('#')[0]]) continue;
    keep[itemKey(id)] = { status: v[i][C.status - 1], note: v[i][C.note - 1], comment: v[i][C.comment - 1] };
    sh.deleteRow(i + 2);
  }
  return keep;
}
/** 정렬(최근 날짜 위) · 머리줄 · 줄 색 · 상태 고르기 · 필터 */
function dress(sh) {
  const w = HEAD.length;
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(1, 1, 1, w).setValues([HEAD]);
  let n = sh.getLastRow() - 1;
  if (n > 1) sh.getRange(2, 1, n, w).sort([{ column: C.date, ascending: false }, { column: C.id, ascending: true }]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, w).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1E3A8A');
  sh.setTabColor('#1E3A8A');
  if (n > 0) {
    const sec = sh.getRange(2, C.sec, n, 1).getValues();
    sh.getRange(2, 1, n, C.comment).setBackgrounds(sec.map(function (r) { const c = SEC_COLOR[r[0]] || '#FFFFFF'; const row = []; for (let i = 0; i < C.comment; i++) row.push(c); return row; }));
    sh.getRange(2, C.sec, n, 1).setFontWeight('bold');
    sh.getRange(2, C.text, n, 1).setWrap(true);
  }
  // 상태: 고르기 + 색
  const rows = Math.max(n, 1) + 200;
  sh.getRange(2, C.status, rows, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUS, true).setAllowInvalid(true).build()).setHorizontalAlignment('center');
  const st = sh.getRange(2, C.status, rows, 1);
  sh.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('완료').setBackground('#16A34A').setFontColor('#FFFFFF').setRanges([st]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('진행중').setBackground('#F97316').setFontColor('#FFFFFF').setRanges([st]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('예정').setBackground('#7C3AED').setFontColor('#FFFFFF').setRanges([st]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('공유').setBackground('#CA8A04').setFontColor('#FFFFFF').setRanges([st]).build(),
  ]);
  // 오른쪽 참고사항·코멘트 칸은 흰 바탕 (적는 칸)
  if (n > 0) sh.getRange(2, C.note, n, 2).setBackground('#FFFFFF');
  sh.setColumnWidth(C.date, 92); sh.setColumnWidth(C.sec, 96); sh.setColumnWidth(C.cat, 120); sh.setColumnWidth(C.lead, 120);
  sh.setColumnWidth(C.text, 340); sh.setColumnWidth(C.status, 70); sh.setColumnWidth(C.at, 92); sh.setColumnWidth(C.note, 220); sh.setColumnWidth(C.comment, 220);
  sh.hideColumns(C.id);
  sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), w).createFilter();
}
function writeSummary(ss, head, rows) {
  let sh = ss.getSheetByName(SUM_NAME);
  if (!sh) sh = ss.insertSheet(SUM_NAME);
  if (rows) { if (sh.getFilter()) sh.getFilter().remove(); sh.clearContents(); }
  const all = [head].concat(rows || []);
  if (rows || sh.getLastRow() === 0) sh.getRange(1, 1, all.length, head.length).setValues(all);
  sh.setFrozenRows(1); sh.setFrozenColumns(2);
  sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#334155').setWrap(true);
  sh.setRowHeight(1, 40);
  sh.setTabColor('#334155');
  if (!sh.getFilter()) sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), head.length).createFilter();
}
function writeTable(ss, name, head, rows, color) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getFilter()) sh.getFilter().remove();
  sh.clearContents();
  const all = [head].concat(rows || []);
  sh.getRange(1, 1, all.length, head.length).setValues(all);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setFontColor('#FFFFFF').setBackground(color);
  sh.setTabColor(color);
  sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), head.length).createFilter();
  sh.setColumnWidth(5, 320);
}
/** 탭 순서: 0. 요약 · 0. 고객별 · 1~4 직원 */
function order(ss, tabs) {
  const names = [SUM_NAME, LEAD_NAME].concat((tabs || []).map(function (t) { return t.tab; }));
  if (!tabs) ss.getSheets().forEach(function (s) { if (/^\d+\. .+ 업무일지$/.test(s.getName())) names.push(s.getName()); });
  names.sort(function (a, b) { return rank(a) - rank(b); });
  names.forEach(function (n, i) { const s = ss.getSheetByName(n); if (s) { ss.setActiveSheet(s); ss.moveActiveSheet(i + 1); } });
}
function rank(n) { if (n === SUM_NAME) return 0; if (n === LEAD_NAME) return 1; const m = /^(\d+)\./.exec(n); return m ? 1 + Number(m[1]) : 99; }
function out(s) { return ContentService.createTextOutput(s); }
