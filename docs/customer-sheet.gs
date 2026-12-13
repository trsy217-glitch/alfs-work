/**
 * 알프스 워크 · 고객 리스트 → 구글 시트 (Apps Script)
 *
 * 탭 3개가 자동으로 만들어지고, 보낼 때마다 지금 상태로 통째로 다시 써집니다.
 *   TM명단            ① TM 이 만든 명단 — 매장명·연락처·업종·담당 TM·통화 수·최근 콜 결과·미팅 약속·부재·거절·단계
 *   영업_미팅_예비샵    ② 이 명단으로 영업부가 1~5차 미팅 관리 + 위탁판매(예비샵): 들어간 수량·비용·홈미팅·계약 → 파트너샵
 *   파트너샵           ③ 계약된 샵 관리 — 출고 누계(재고)·재발주·web3d·AI 비서 세팅·사용
 * 앱 '영업부 → 고객 시트'에서 '구글 시트로 보내기'를 누르거나, 매일 밤 자동으로 보내집니다.
 *
 * 설정 순서
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 고객 리스트'). 고객 연락처가 들어가니 공유는 꼭 필요한 사람만.
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꿉니다.
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) [배포] → [새 배포] → 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포 → 권한 허용
 * 4) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      CUSTOMER_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      CUSTOMER_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 시트에서 직접 고친 내용은 다음 보내기 때 앱 내용으로 덮어써집니다 — 고칠 것은 앱에서 고쳐 주세요.
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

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
      let sh = ss.getSheetByName(t.name);
      if (!sh) sh = ss.insertSheet(t.name);
      sh.clearContents();
      const rows = [t.head].concat(t.rows || []);
      sh.getRange(1, 1, rows.length, t.head.length).setValues(rows.map(function (r) { return r.slice(0, t.head.length).concat(new Array(Math.max(0, t.head.length - r.length)).fill('')); }));
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, t.head.length).setFontWeight('bold').setBackground('#EEF2F7');
      sh.getRange(1, t.head.length + 2).setValue('보낸 시각: ' + new Date(d.sentAt || Date.now()).toLocaleString('ko-KR') + ' · ' + (d.by || ''));
    });
    return out('ok');
  } finally { lock.releaseLock(); }
}
function out(s) { return ContentService.createTextOutput(s); }
