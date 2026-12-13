/**
 * 알프스 워크 · 업무일지 → 구글 시트 (Apps Script)
 *
 * 직원마다 탭이 하나씩 자동으로 생깁니다: '업무일지_이소영', '업무일지_황은경' …  (각자의 업무 시트)
 * 한 줄 = 일지의 한 항목: 날짜 · 이름 · 부서 · 분류 · 한 일 · 완료 · 자동 · 공유·이슈 · 내일 할 일 · 일지 ID
 * 같은 일지를 다시 보내면(고쳐서 저장) 그 일지 ID 줄을 지우고 새로 씁니다.
 * 앱에서 일지를 저장할 때마다 보내지고, '업무일지 → 모아보기 → 구글 시트로 보내기'로 한꺼번에 다시 보낼 수도 있어요.
 *
 * 설정 순서
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 업무일지'). 알프스 내부용이니 공유는 필요한 사람만.
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꿉니다.
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) [배포] → [새 배포] → 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포 → 권한 허용
 * 4) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      JOURNAL_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      JOURNAL_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 각자 자기 탭만 보게 하려면: 시트를 직원별 파일로 나누지 않아도, 탭 보호([데이터] → [시트 및 범위 보호])로 편집 권한을 나눌 수 있어요.
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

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
    Object.keys(d.people).forEach(function (name) {
      const sh = tab(ss, ('업무일지_' + name).slice(0, 90), d.head);
      removeIds(sh, ids, d.head.length);
      const rows = d.people[name];
      if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, d.head.length).setValues(rows);
      sortByDate(sh, d.head.length);
    });
    return out('ok');
  } finally { lock.releaseLock(); }
}

function tab(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(head); sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#EEF2F7'); }
  return sh;
}
function removeIds(sh, ids, width) {
  const n = sh.getLastRow();
  if (n < 2) return;
  const v = sh.getRange(2, width, n - 1, 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (ids[v[i][0]]) sh.deleteRow(i + 2);
}
function sortByDate(sh, width) {
  const n = sh.getLastRow();
  if (n > 2) sh.getRange(2, 1, n - 1, width).sort([{ column: 1, ascending: true }]);
}
function out(s) { return ContentService.createTextOutput(s); }
