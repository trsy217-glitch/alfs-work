/**
 * 알프스 워크 · 고객 리스트 → 구글 시트 (Apps Script)
 *
 * 탭 4개 (번호 순서대로 정렬됩니다)
 *   0. 업종별 요약         업종(카테고리)마다 단계별 고객 수 · 홈미팅 · 예비샵 수량 · web3d · AI 비서
 *   1. TM 명단             TM 이 만든 명단 — 매장명·연락처·업종·담당 TM·통화 수·최근 콜 결과·미팅 약속·부재·거절·단계
 *   2. 영업·미팅·예비샵     1~5차 미팅 + 위탁판매(예비샵): 들어간 수량·비용·홈미팅·계약 → 파트너샵
 *   3. 파트너샵            계약된 샵 관리 — 출고 누계(재고)·재발주·web3d·AI 비서 세팅·사용
 * 각 탭 머리줄에는 필터가 걸려 있어 '업종' 열로 카테고리별로 골라 볼 수 있어요.
 *
 * ── 처음 한 번 ──
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 고객 리스트'). 고객 연락처가 들어가니 공유는 꼭 필요한 사람만.
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꾼 뒤 저장(💾).
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) 편집기 위쪽 함수 고르는 칸에서 'setup' 을 고르고 [▶ 실행] → 권한 허용
 *    → 시트에 탭 4개(0·1·2·3)가 머리줄과 함께 바로 만들어집니다. (시트를 새로 고치면 '알프스' 메뉴도 생겨요)
 * 4) [배포] → [새 배포] → 톱니바퀴에서 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포
 * 5) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      CUSTOMER_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      CUSTOMER_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 6) 앱 '영업부 → 고객 시트 → 구글 시트로 보내기' (대표·팀장) — 이후 매일 밤 자동.
 * 코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전: 새 버전 → 배포 (주소는 그대로).
 * 시트에서 직접 고친 내용은 다음 보내기 때 앱 내용으로 덮어써집니다 — 고칠 것은 앱에서 고쳐 주세요.
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

// 앱이 아직 한 번도 안 보냈어도 탭 구조가 보이도록 (앱의 shared/customerSheets.js 와 같은 머리줄)
const TABS = [
  { name: '0. 업종별 요약', color: '#334155', head: ['업종', '전체', '발굴·통화 (TM)', '미팅 예약', '미팅 진행', '계약 협의', '예비샵', '파트너샵', '미결·보류·무산', '홈미팅', '예비샵 수량(병)', '파트너샵 web3d 운영', 'AI 비서 사용'] },
  { name: '1. TM 명단', old: 'TM명단', color: '#0F766E', head: ['등록일', '매장명', '원장·담당자', '연락처', '업종', '지역', '담당 TM', '통화 수', '최근 통화', '최근 콜 결과', '미팅 약속', '부재', '거절', '현재 단계', '메모', '최근 기록일', '보류·거절 사유', '다시 연락', '영업부 전달 (미팅)', '전달 확인'] },
  { name: '2. 영업·미팅·예비샵', old: '영업_미팅_예비샵', color: '#B91C1C', head: ['매장명', '업종', '담당 영업', '단계', '미팅 수', '1차 미팅', '2차 미팅', '3차 미팅', '4차 미팅', '5차 미팅', '홈미팅', '예비샵', '들어간 수량(병)', '예비샵 시작', '진행 일차', '비용(원)', '비용 내역', '계약', '계약 금액(원)', '계약일', '파트너샵', '다음 미팅', '영업부 전달 확인', '최근 진행 (기록)', '최근 기록일'] },
  { name: '3. 파트너샵', old: '파트너샵', color: '#15803D', head: ['매장명', '업종', '연락처', '계약일', '담당 매니저', '출고 누계(병)', '최근 출고', '다음 재발주', 'web3d', 'AI 비서 세팅', 'AI 비서 사용', '마지막 관리', '관리 메모'] },
];

function onOpen() {
  SpreadsheetApp.getUi().createMenu('알프스').addItem('탭 만들기·정리 (setup)', 'setup').addToUi();
}

/** 탭 4개를 머리줄·필터·색과 함께 만들고 번호 순서로 정렬 (이미 있으면 내용은 두고 모양만 맞춤) */
function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  TABS.forEach(function (t) { prepare(ss, t, null); });
  order(ss);
  const blank = ss.getSheetByName('시트1') || ss.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(blank);
  ss.setActiveSheet(ss.getSheetByName(TABS[1].name));
}

function doPost(e) {
  const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (d.secret !== SECRET) return out('no');
  if (d.ping) return out('pong');
  if (!d.tabs) return out('bad');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    d.tabs.forEach(function (t) {
      const style = TABS.filter(function (x) { return x.name === t.name; })[0] || {};
      prepare(ss, { name: t.name, old: t.old || style.old, color: style.color, head: t.head }, t.rows || []);
    });
    order(ss);
    stamp(ss, d);
    return out('ok');
  } finally { lock.releaseLock(); }
}

/** 탭 준비: 예전 이름이면 새 이름으로 바꾸고, rows 가 있으면 통째로 다시 씀 */
function prepare(ss, t, rows) {
  let sh = ss.getSheetByName(t.name);
  if (!sh && t.old && ss.getSheetByName(t.old)) { sh = ss.getSheetByName(t.old); sh.setName(t.name); }
  if (!sh) sh = ss.insertSheet(t.name);
  const w = t.head.length;
  if (rows) {
    if (sh.getFilter()) sh.getFilter().remove();
    sh.clearContents();
    const all = [t.head].concat(rows.map(function (r) { const x = r.slice(0, w); while (x.length < w) x.push(''); return x; }));
    sh.getRange(1, 1, all.length, w).setValues(all);
  } else if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, w).setValues([t.head]);
  }
  sh.setFrozenRows(1);
  sh.setFrozenColumns(t.name.indexOf('1.') === 0 ? 2 : 1);
  sh.getRange(1, 1, 1, w).setFontWeight('bold').setFontColor('#FFFFFF').setBackground(t.color || '#334155').setWrap(true).setVerticalAlignment('middle');
  sh.setRowHeight(1, 34);
  if (t.color) sh.setTabColor(t.color);
  const last = Math.max(sh.getLastRow(), 2);
  if (!sh.getFilter()) sh.getRange(1, 1, last, w).createFilter();   // 머리줄 필터 → '업종' 열로 카테고리별 보기
  if (t.name.indexOf('0.') === 0 && sh.getLastRow() > 1) sh.getRange(sh.getLastRow(), 1, 1, w).setFontWeight('bold').setBackground('#F1F5F9');
  sh.autoResizeColumns(1, w);
  for (let c = 1; c <= w; c++) if (sh.getColumnWidth(c) > 260) sh.setColumnWidth(c, 260);
}

function order(ss) {
  TABS.forEach(function (t, i) { const sh = ss.getSheetByName(t.name); if (sh) { ss.setActiveSheet(sh); ss.moveActiveSheet(i + 1); } });
}
function stamp(ss, d) {
  const sh = ss.getSheetByName(TABS[0].name);
  if (sh) sh.getRange(1, TABS[0].head.length + 2).setValue('보낸 시각: ' + new Date(d.sentAt || Date.now()).toLocaleString('ko-KR') + ' · ' + (d.by || ''));
}
function out(s) { return ContentService.createTextOutput(s); }
