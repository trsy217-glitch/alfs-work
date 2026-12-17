/**
 * 알프스 워크 · 업무일지 → 구글 시트 (Apps Script)
 *
 * 탭
 *   0. 분류별 요약          직원 × 월마다 8가지 분류 개수 (영업·예비샵·파트너샵 관리 / 마케팅·콘텐츠 / 재고·출고·택배 · 매출·정산·비용 / 회의·교육 · 행정·기타)
 *   업무일지_이름 (직원마다)  한 줄 = 일지의 한 항목: 날짜 · 이름 · 부서 · 분류 · 고객 · 한 일 · 완료 · 자동 · 공유·이슈 · 내일 할 일 · 일지 ID
 *                          머리줄 필터로 '부서'·'분류'·'고객' 열을 골라 분류별·고객별로 볼 수 있어요.
 *   0. 고객별 업무          고객마다 누가 언제 무엇을 했는지 (전체 직원 일지에서 고객이 연결된 항목)
 * 같은 일지를 다시 보내면(고쳐서 저장) 그 일지 ID 줄을 지우고 새로 씁니다.
 * 앱에서 일지를 저장할 때마다 보내지고, '업무일지 → 모아보기 → 구글 시트로 보내기'로 한꺼번에 다시 보낼 수도 있어요.
 *
 * ── 처음 한 번 ──
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 업무일지').
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꾼 뒤 저장(💾).
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) 함수 고르는 칸에서 'setup' → [▶ 실행] → 권한 허용  → '0. 분류별 요약' 탭이 바로 생겨요. ('알프스' 메뉴도 생김)
 * 4) [배포] → [새 배포] → 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포
 * 5) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      JOURNAL_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      JOURNAL_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 6) 앱 '업무일지 → 모아보기 → 구글 시트로 보내기' → 직원마다 '업무일지_이름' 탭이 생기고(아직 안 쓴 사람도), 요약이 채워져요.
 * 코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전: 새 버전 → 배포 (주소는 그대로).
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

const HEAD = ['날짜', '이름', '부서', '분류', '고객', '한 일', '완료', '자동', '공유·이슈', '내일 할 일', '일지 ID'];
const LEAD_NAME = '0. 고객별 업무';
const SUM_NAME = '0. 분류별 요약';
const SUM_HEAD = ['이름', '월', '일지 쓴 날', '영업 (통화·미팅) (영업부)', '예비샵 (영업부)', '파트너샵 관리 (영업부)', '마케팅·콘텐츠 (기획부)', '재고·출고·택배 (운영관리)', '매출·정산·비용 (운영관리)', '회의·교육 (공통)', '행정·기타 (공통)', '합계', '공유·이슈 건수'];
// 분류마다 색 (D열 '분류' 칸)
const CAT_COLOR = { '영업 (통화·미팅)': '#FEE2E2', '예비샵': '#FFEDD5', '파트너샵 관리': '#DCFCE7', '마케팅·콘텐츠': '#E0E7FF', '재고·출고·택배': '#CCFBF1', '매출·정산·비용': '#FEF9C3', '회의·교육': '#F3E8FF', '행정·기타': '#F1F5F9' };

function onOpen() {
  SpreadsheetApp.getUi().createMenu('알프스').addItem('탭 만들기·정리 (setup)', 'setup').addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  writeSummary(ss, SUM_HEAD, null);
  ss.getSheets().forEach(function (sh) { if (sh.getName().indexOf('업무일지_') === 0) dress(sh, HEAD.length); });
  order(ss);
  const blank = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
}

function doPost(e) {
  const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (d.secret !== SECRET) return out('no');
  if (d.ping) return out('pong');
  if (!d.people || !d.head) return out('bad');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const ids = {};
    (d.ids || []).forEach(function (id) { ids[id] = true; });
    const names = (d.members || []).slice();
    Object.keys(d.people).forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
    names.forEach(function (name) {
      const sh = tab(ss, ('업무일지_' + name).slice(0, 90), d.head);
      const rows = d.people[name] || [];
      removeIds(sh, ids, d.head.length);
      if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, d.head.length).setValues(rows);
      sortByDate(sh, d.head.length);
      dress(sh, d.head.length);
    });
    if (d.summary) writeSummary(ss, d.summary.head, d.summary.rows);
    if (d.byLead) writeTable(ss, LEAD_NAME, d.byLead.head, d.byLead.rows, '#0F766E');
    order(ss);
    return out('ok');
  } finally { lock.releaseLock(); }
}

function tab(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, head.length).setValues([head]);
  // 예전 머리줄(고객 열 없음)이면 '고객' 열을 끼워 넣어 맞춤
  const cur = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
  if (cur.indexOf('고객') < 0 && cur.indexOf('분류') >= 0) sh.insertColumnAfter(cur.indexOf('분류') + 1);
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  return sh;
}
/** 머리줄 색·고정·필터 + 분류 칸 색 */
function dress(sh, w) {
  if (sh.getLastRow() === 0) sh.getRange(1, 1, 1, w).setValues([HEAD]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, 1, w).setFontWeight('bold').setFontColor('#FFFFFF').setBackground('#1E3A8A');
  sh.setTabColor('#1E3A8A');
  if (sh.getFilter()) sh.getFilter().remove();
  sh.getRange(1, 1, Math.max(sh.getLastRow(), 2), w).createFilter();   // '부서'·'분류' 열로 골라 보기
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    const cats = sh.getRange(2, 4, n, 1).getValues();
    sh.getRange(2, 4, n, 1).setBackgrounds(cats.map(function (r) { return [CAT_COLOR[r[0]] || '#FFFFFF']; }));
  }
  sh.setColumnWidth(5, 320);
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
function removeIds(sh, ids, width) {
  const n = sh.getLastRow();
  if (n < 2) return;
  if (sh.getFilter()) sh.getFilter().remove();
  const col = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].indexOf('일지 ID') + 1 || width;
  const v = sh.getRange(2, col, n - 1, 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (ids[v[i][0]]) sh.deleteRow(i + 2);
}
function sortByDate(sh, width) {
  const n = sh.getLastRow();
  if (sh.getFilter()) sh.getFilter().remove();
  if (n > 2) sh.getRange(2, 1, n - 1, width).sort([{ column: 1, ascending: true }]);
}
function order(ss) {
  const lead = ss.getSheetByName(LEAD_NAME);
  if (lead) { ss.setActiveSheet(lead); ss.moveActiveSheet(1); }
  const sum = ss.getSheetByName(SUM_NAME);
  if (sum) { ss.setActiveSheet(sum); ss.moveActiveSheet(1); }
}
function out(s) { return ContentService.createTextOutput(s); }
