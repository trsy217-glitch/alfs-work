/**
 * 알프스 워크 · 미네랄 재고 + 매출·매입 장부 → 구글 시트 (Apps Script)
 *
 * 탭 4개가 자동으로 만들어집니다.
 *   월별요약     — 한 달에 한 줄: 매출 · 매입 · 차익 · 미수금 · 미지급 · 비용(영수증) · 남는 돈 · 미네랄 재고
 *   매출매입     — 그 달 장부 한 줄씩 (미네랄 재고에서 자동 + 미네랄이 아닌 직접 입력)
 *   재고입출고   — 그 달 미네랄 입고·출고 한 줄씩 (수량·단가·금액·거래처·결제 여부·담당)
 *   현재재고     — 품목별 입고 합계 · 출고 합계 · 남은 수량 (가장 최근에 보낸 달 기준)
 * 같은 달을 다시 보내면 그 달 줄을 지우고 새로 씁니다. 앱에서 재고를 적을 때마다, 그리고 매일 밤 자동으로 보내집니다.
 *
 * 설정 순서
 * 1) 구글 시트를 새로 만듭니다 (예: '알프스 재고·매출매입'). 알프스 내부용이니 공유하지 마세요.
 * 2) [확장 프로그램] → [Apps Script] 에 이 코드를 통째로 붙여 넣고, 아래 SECRET 을 아무 긴 문자열로 바꿉니다.
 *    ⚠️ 실제 SECRET 값은 편집기에만 넣고, GitHub(공개 저장소)의 이 파일에는 쓰지 마세요.
 * 3) [배포] → [새 배포] → 유형: 웹 앱 / 실행: 나 / 액세스 권한: 모든 사용자 → 배포 → 권한 허용
 * 4) Vercel(alfs-work) 환경 변수에 넣고 Redeploy:
 *      BOOK_SHEET_URL    = 웹 앱 URL (/exec 로 끝남)
 *      BOOK_SHEET_SECRET = 아래 SECRET 과 같은 값
 * 코드를 고친 뒤에는 [배포] → [배포 관리] → 연필 → 버전: 새 버전 → 배포 (주소는 그대로).
 */
const SECRET = '여기에-아무-긴-문자열을-넣으세요';

const SUMMARY_HEAD = ['월', '매출(원)', '매입(원)', '차익(원)', '미수금(원)', '미지급(원)', '미네랄 매출', '미네랄 매입', '비용·영수증(원)', '남는 돈(원)', '미네랄 재고(남은 수량)', '보낸 시각', '보낸 사람'];
const BOOK_HEAD = ['월', '날짜', '구분', '금액(+매출 / −매입)', '품목', '수량', '거래처', '결제', '어디서', '담당', '메모'];
const STOCK_HEAD = ['월', '날짜', '입고/출고', '품목', '수량', '단가(원)', '금액(원)', '거래처', '결제', '담당', '메모'];
const LEVEL_HEAD = ['품목', '입고 합계', '출고 합계', '남은 수량', '기준 월', '보낸 시각'];

function doPost(e) {
  const d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  if (d.secret !== SECRET) return out('no');
  if (d.ping) return out('pong');
  if (!d.month || !d.totals) return out('bad');

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sum = tab(ss, '월별요약', SUMMARY_HEAD);
    const book = tab(ss, '매출매입', BOOK_HEAD);
    const stock = tab(ss, '재고입출고', STOCK_HEAD);
    const level = tab(ss, '현재재고', LEVEL_HEAD);
    [sum, book, stock].forEach(function (sh) { removeMonth(sh, d.month); });

    const t = d.totals;
    const left = (d.levels || []).reduce(function (n, l) { return n + (Number(l.left) || 0); }, 0);
    sum.appendRow([d.month, t.sales, t.purchases, t.gross, t.unpaidSales, t.unpaidPurchases, t.mineralSales, t.mineralPurchases, t.expenses, t.net, left, new Date(d.sentAt || Date.now()), d.by || '']);
    sortByFirst(sum);

    const br = (d.book || []).map(function (r) { return [d.month, r.date, r.kind, r.sign, r.item, r.qty, r.party, r.paid, r.from, r.person, r.memo]; });
    if (br.length) book.getRange(book.getLastRow() + 1, 1, br.length, BOOK_HEAD.length).setValues(br);

    const sr = (d.stockRows || []).map(function (r) { return [d.month, r.date, r.kind, r.item, r.qty, r.unitPrice, r.amount, r.party, r.paid, r.person, r.memo]; });
    if (sr.length) stock.getRange(stock.getLastRow() + 1, 1, sr.length, STOCK_HEAD.length).setValues(sr);

    // 현재재고: 가장 최근 달을 보냈을 때만 바꿈 (지난달을 다시 보내도 지금 재고가 뒤로 가지 않게)
    const latest = String(level.getRange(2, 5).getValue() || '');
    if (!latest || d.month >= latest) {
      if (level.getLastRow() > 1) level.getRange(2, 1, level.getLastRow() - 1, LEVEL_HEAD.length).clearContent();
      const lr = (d.levels || []).map(function (l) { return [l.item, l.in, l.out, l.left, d.month, new Date(d.sentAt || Date.now())]; });
      if (lr.length) level.getRange(2, 1, lr.length, LEVEL_HEAD.length).setValues(lr);
    }
  } finally { lock.releaseLock(); }
  return out('ok');
}

function out(t) { return ContentService.createTextOutput(t); }

function tab(ss, name, head) {
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.appendRow(head);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#E8EDF5');
  }
  return sh;
}

function removeMonth(sh, month) {
  const n = sh.getLastRow() - 1;
  if (n < 1) return;
  const vals = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (let i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === month) sh.deleteRow(i + 2);
}

function sortByFirst(sh) {
  if (sh.getLastRow() > 2) sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).sort({ column: 1, ascending: false });
}

// 편집기에서 ▶ 실행으로 확인용 ('2000-01' 예시 줄이 생기면 정상 → 지워 주세요)
function 테스트() {
  doPost({ postData: { contents: JSON.stringify({
    secret: SECRET, by: '테스트', sentAt: new Date().toISOString(), month: '2000-01',
    totals: { sales: 650000, purchases: 400000, gross: 250000, unpaidSales: 130000, unpaidPurchases: 0, mineralSales: 650000, mineralPurchases: 400000, expenses: 50000, net: 200000 },
    levels: [{ item: '오륜미네랄 1,000ml', in: 10, out: 5, left: 5 }],
    stockRows: [{ date: '2000-01-03', kind: '입고', item: '오륜미네랄 1,000ml', qty: 10, unitPrice: 40000, amount: 400000, party: '총공급업자', paid: '결제 완료', person: '테스트', memo: '' }],
    book: [{ date: '2000-01-03', kind: '매입', sign: -400000, item: '오륜미네랄 1,000ml', qty: 10, party: '총공급업자', paid: '결제 완료', from: '미네랄 재고', person: '테스트', memo: '' }],
  }) } });
}
