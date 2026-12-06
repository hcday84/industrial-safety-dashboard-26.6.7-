// 대시보드 등록 현황 집계: 자격증 수, 도서 수, 전자책 수
//
//   node scripts/stats.js                          → 현황을 출력
//   node scripts/stats.js --append reports/X.md    → 그 리포트 끝에 "등록 현황" 절을 덧붙인다
//
// 화·목 예약 작업과 매달 1일 점검이 끝날 때 실행해 최종 보고에 넣는다.
// "지난 커밋 대비"는 git HEAD의 books_data.js와 비교한 값이라, 커밋 전에 실행하면 이번 작업의 증감이 된다.
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// 자격증: certs_data.js의 CERTIFICATIONS, 분류는 app.js의 이름 목록(화면 첫 페이지와 같은 계산)
const CERTS = new Function(read('certs_data.js') + ';return CERTIFICATIONS')();
const app = read('app.js');
const nameSet = v => {
  const m = app.match(new RegExp(String.raw`const ${v} = new Set\((\[[\s\S]*?\])\);`));
  return new Set(m ? new Function('return ' + m[1])() : []);
};
const PRO = nameSet('PROFESSIONAL_CERT_NAMES'), PRIV = nameSet('PRIVATE_CERT_NAMES'), GOV = nameSet('GOVERNMENT_CERT_NAMES');

function bookStats(src) {
  const RB = new Function(src + ';return REAL_BOOKS')();
  const lines = Object.values(RB).flat();
  const uniq = new Map();
  for (const b of lines) { const k = b.isbn || b.pageUrl || b.title; if (!uniq.has(k)) uniq.set(k, b); }
  const books = [...uniq.values()];
  return {
    certsWithBooks: Object.values(RB).filter(l => l.length).length,
    lines: lines.length,
    books: books.length,
    soldOut: books.filter(b => b.saleStatus).length,
    ebook: books.filter(b => b.hasEbook === true).length,
    ebookProducts: new Set(lines.filter(b => b.hasEbook === true && b.ebookUrl).map(b => b.ebookUrl)).size,
    noEbook: books.filter(b => b.hasEbook === false).length,
    unknown: books.filter(b => b.hasEbook === undefined).length,
  };
}

const now = bookStats(read('books_data.js'));
let prev = null;
try { prev = bookStats(execSync('git show HEAD:books_data.js', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })); } catch (e) { /* git 없음 */ }
const d = k => {
  if (!prev) return '';
  const v = now[k] - prev[k];
  return v ? ` (${v > 0 ? '+' : ''}${v.toLocaleString()})` : '';
};
const n = v => v.toLocaleString();

const names = Object.keys(CERTS);
const pro = names.filter(x => PRO.has(x)).length, priv = names.filter(x => PRIV.has(x)).length, gov = names.filter(x => GOV.has(x)).length;
const md = [
  '## 등록 현황', '',
  `| 항목 | 개수 |`, `|---|---|`,
  `| 자격증 | ${n(names.length)}개 (국가기술 ${names.length - pro - priv - gov} · 국가전문 ${pro} · 민간 ${priv} · 공무원 ${gov}) · 수험서 있는 자격증 ${now.certsWithBooks}${d('certsWithBooks')} |`,
  `| 도서 | ${n(now.books)}권${d('books')} (자격증별 ${n(now.lines)}줄${d('lines')} · 품절·절판 ${now.soldOut}${d('soldOut')}) |`,
  `| 전자책 | ${n(now.ebook)}권${d('ebook')} (전자책 상품 ${n(now.ebookProducts)}종 · 전자책 없음 ${n(now.noEbook)}${d('noEbook')} · 미확인 ${now.unknown}${d('unknown')}) |`,
  '', prev ? '괄호 안의 +/−는 지난 커밋 대비 증감이다.' : '', '',
].join('\n');

const i = process.argv.indexOf('--append');
if (i > 0 && process.argv[i + 1]) {
  const f = path.resolve(process.cwd(), process.argv[i + 1]);
  const body = fs.readFileSync(f, 'utf8').replace(/\n## 등록 현황[\s\S]*$/, '').replace(/\s*$/, '\n');
  fs.writeFileSync(f, body + '\n' + md);
}
console.log(md);
