// 후속판 교체 (월간 점검 리포트의 "후속판 출간" 목록을 사람이 보고 실행 — scripts/check-books.js는 찾기만 하고 자동 교체하지 않음)
//
//   node scripts/apply-successors.js            → books_data.js 교체 + reports/successors-YYYY-MM-DD.md
//   node scripts/apply-successors.js --dry-run  → 리포트만 작성(books_data.js는 그대로)
//
// scripts/check-books.js와 같은 방식으로 후속판을 다시 찾아(한 번 더 조회) 각 줄을 새 판으로 바꾼다.
//   - 같은 출판사 + 연도 뺀 제목이 같은 다음 해 판만(과목·급수·필기/실기가 다르면 다른 책이라 후보에 안 잡힘)
//   - 옛 판의 rating·reviews·saleStatus·hasEbook·ebookUrl은 넘기지 않는다(2026-10-22·2026-11-23 결정).
//     전자책은 이 스크립트 뒤에 `node scripts/check-books.js --ebooks-only --apply-ebooks`로 다시 대조한다.
//   - tags(베스트·추천)는 그대로 유지한다 — 목요일 refresh-rankings.js가 판매량·평점으로 다시 매긴다.
//   - 표지가 교보 플레이스홀더(34,150바이트)면 imageUrl은 null.
//   - 같은 책이 여러 자격증에 등록돼 있으면 그 줄을 모두 바꾼다.
//   - 같은 자격증 목록에 새 판이 이미 있으면 옛 판 줄은 바꾸지 않고 지운다(중복 방지).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BOOKS_FILE = path.join(ROOT, 'books_data.js');
const DRY_RUN = process.argv.includes('--dry-run');
const CONCURRENCY = 6;
const PLACEHOLDER_BYTES = 34150;
const SUCC_MARK = ' //__SUCC__'; // 이번에 교체한 줄 표시(저장 전에 지운다)

const dec = s => s.replace(/&amp;/g, '&').replace(/&#40;/g, '(').replace(/&#41;/g, ')').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const norm = s => s.replace(/20\d\d년?(판)?/g, '').replace(/[\s·・ㆍ,.\-()[\]&+/!:~'"]/g, '');
const esc = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

function parseSearch(html) {
  const out = [];
  for (const raw of html.split('<li class="prod_item"').slice(1)) {
    const p = raw.replace(/<!--[\s\S]*?-->/g, '');
    const g = re => (p.match(re) || [])[1] || null;
    if (g(/data-code="(\w+)"/) !== 'KOR') continue;
    const num = s => s ? +s.replace(/[^\d]/g, '') : null;
    const pub = p.match(/class="prod_publish">\s*<a[^>]*>([^<]+)<\/a>/);
    const authorBox = (p.split('prod_author_group')[1] || '').split('auto_overflow_footer')[0];
    out.push({
      pid: g(/data-pid="(S\d+)"/), isbn: g(/data-bid="(\d+)"/), status: g(/data-cdtn-code="(\d+)"/),
      title: dec(g(/data-name="([^"]*)"/) || '').trim(),
      author: [...authorBox.matchAll(/class="author[^"]*">([^<]+)<\/a>/g)].map(m => dec(m[1].trim())).join(', '),
      publisher: pub ? dec(pub[1].trim()) : '',
      price: num(g(/<span class="price">\s*<span class="val">([\d,]+)<\/span>/)),
      orig: num(g(/<span class="price_normal">[\s\S]*?<s class="val">([\d,]+)/)),
      pct: g(/<span class="percent">([^<]+)<\/span>/),
    });
  }
  return out;
}

const FETCH_TIMEOUT_MS = 15000;

async function search(keyword) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch('https://search.kyobobook.co.kr/search?keyword=' + encodeURIComponent(keyword) + '&len=40', { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (r.ok) return parseSearch(await r.text());
    } catch (e) { /* 재시도(타임아웃 포함) */ }
    await new Promise(res => setTimeout(res, 1500 * (attempt + 1)));
  }
  return null;
}

async function isPlaceholder(isbn) {
  try {
    const r = await fetch(`https://contents.kyobobook.co.kr/sih/fit-in/458x0/pdt/${isbn}.jpg`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    return !r.ok || (await r.arrayBuffer()).byteLength === PLACEHOLDER_BYTES;
  } catch (e) { return true; }
}

async function pool(items, fn) {
  const q = items.slice();
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => { while (q.length) await fn(q.shift()); }));
}

(async () => {
  const src = fs.readFileSync(BOOKS_FILE, 'utf8');
  const REAL_BOOKS = new Function(src + ';return REAL_BOOKS')();
  const thisYear = new Date().getFullYear();

  // ISBN 단위로 묶기(같은 책이 여러 자격증에 등록돼 있을 수 있음) — scripts/check-books.js와 같은 방식
  const byIsbn = new Map();
  for (const [cert, list] of Object.entries(REAL_BOOKS)) {
    for (const b of list) {
      const isbn = b.isbn || ((b.imageUrl || '').match(/pdt\/(97[89]\d{10})/) || [])[1];
      if (!isbn) continue;
      if (!byIsbn.has(isbn)) byIsbn.set(isbn, { isbn, book: b, certs: [] });
      byIsbn.get(isbn).certs.push(cert);
    }
  }

  const successors = [], failed = [];
  let done = 0;
  await pool([...byIsbn.values()], async entry => {
    const { isbn, book } = entry;
    const y = +((book.title.match(/(20\d\d)/) || [])[1] || 0);
    if (!y || y > thisYear) return;
    const cands = await search(book.title.replace(String(y), String(y + 1)));
    if (!cands) { failed.push(entry); return; }
    const key = norm(book.title);
    const succ = cands.find(c => c.isbn !== isbn && ['001', '008'].includes(c.status) &&
      c.title.includes(String(y + 1)) && c.publisher === book.publisher && norm(c.title) === key);
    if (succ) successors.push({ ...entry, succ });
    if (++done % 200 === 0) console.log(`${done}/${byIsbn.size}`);
  });

  // 후속판 표지·가격(상세) 확인
  await pool(successors, async e => {
    e.placeholder = await isPlaceholder(e.succ.isbn);
  });

  // books_data.js 줄 교체: 같은 ISBN(또는 표지 URL의 ISBN)을 쓰는 줄을 모두 새 판으로
  let out = src, replaced = 0;
  const notFound = [];
  for (const e of successors) {
    const { isbn, succ, placeholder } = e;
    const lines = out.split('\n');
    let hit = 0;
    const next = lines.map(line => {
      if (!line.includes('title:') || (!line.includes(`'${isbn}'`) && !line.includes(`/${isbn}.jpg`))) return line;
      const tags = (line.match(/tags: \[[^\]]*\]/) || ['tags: []'])[0];
      const parts = [
        `title: '${esc(succ.title)}'`, `author: '${esc(succ.author)}'`, `publisher: '${esc(succ.publisher)}'`,
        `price: ${succ.price}`, `originalPrice: ${succ.orig || succ.price}`, `discount: '${(succ.pct || '0%').trim()}'`,
        tags, `isbn: '${succ.isbn}'`, `imageUrl: ${placeholder ? 'null' : `KB('${succ.isbn}')`}`,
        `pageUrl: 'https://product.kyobobook.co.kr/detail/${succ.pid}'`,
      ];
      hit++;
      return `    { ${parts.join(', ')} },${SUCC_MARK}`;
    }).join('\n');
    if (hit) { out = next; replaced += hit; } else notFound.push(e);
  }

  // 같은 자격증 목록에 새 판이 이미 있으면, 교체한 옛 판 줄은 지운다(중복 방지 — 월간 점검 규칙)
  const removed = [];
  {
    const lineIsbn = l => l.includes('title:') ? (l.match(/isbn: '(\d{13})'/) || l.match(/pdt\/(97[89]\d{10})\.jpg/) || [])[1] : null;
    const certOf = l => (l.match(/^  (['"])(.+?)\1: \[/) || [])[2];
    const lines = out.split('\n');
    // 1차: 자격증 블록마다 교체하지 않은 줄의 ISBN
    const kept = new Map();
    let cert = '';
    for (const l of lines) {
      if (certOf(l)) { cert = certOf(l); kept.set(cert, new Set()); continue; }
      const isbn = lineIsbn(l);
      if (isbn && !l.endsWith(SUCC_MARK)) kept.get(cert).add(isbn);
    }
    // 2차: 교체한 줄의 새 ISBN이 그 블록에 이미 있으면(또는 같은 블록에서 두 번째로 나오면) 그 줄을 지운다
    let seen = new Set();
    out = lines.filter(l => {
      if (certOf(l)) { cert = certOf(l); seen = new Set(); return true; }
      if (!l.endsWith(SUCC_MARK)) return true;
      const isbn = lineIsbn(l);
      if (kept.get(cert).has(isbn) || seen.has(isbn)) {
        removed.push({ cert, title: (l.match(/title: '((?:[^'\\]|\\.)*)'/) || [])[1] });
        return false;
      }
      seen.add(isbn);
      return true;
    }).join('\n').split(SUCC_MARK).join('');
  }

  if (out !== src && !DRY_RUN) {
    new Function(out + ';return REAL_BOOKS')(); // 문법 확인
    fs.writeFileSync(BOOKS_FILE, out);
  }

  const today = new Date().toISOString().slice(0, 10);
  const md = [
    `# 후속판 교체 (${today})${DRY_RUN ? ' — dry-run' : ''}`, '',
    `- 후속판 ${successors.length}건 · 줄 교체 ${replaced - removed.length} · 옛 판 줄 삭제 ${removed.length}(찾지 못한 줄 ${notFound.length}) · 표지 없음 ${successors.filter(e => e.placeholder).length} · 조회 실패 ${failed.length}`,
    '', '전자책은 다음에 `node scripts/check-books.js --ebooks-only --apply-ebooks`로 다시 대조한다.', '',
    `## 교체 (${successors.length})`, '', '| 자격증 | 옛 판 | 새 판 | 표지 |', '|---|---|---|---|',
    ...successors.map(e => `| ${e.certs.join(', ')} | ${e.book.title} (${e.isbn}) | ${e.succ.title} (${e.succ.isbn}) | ${e.placeholder ? '없음' : '있음'} |`), '',
    ...(removed.length ? [`## 새 판이 이미 있어 옛 판 줄 삭제 (${removed.length})`, '', ...removed.map(r => `- ${r.cert}: ${r.title}`), ''] : []),
    ...(notFound.length ? [`## 줄을 찾지 못함 (${notFound.length})`, '', ...notFound.map(e => `- ${e.book.title} (${e.isbn})`), ''] : []),
    ...(failed.length ? [`## 조회 실패 (${failed.length})`, '', ...failed.map(e => `- ${e.book.title} (${e.isbn})`), ''] : []),
  ].join('\n');
  const reportDir = path.join(ROOT, 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `successors-${today}.md`);
  fs.writeFileSync(reportPath, md);
  console.log(md.split('\n')[2]);
  console.log('리포트:', reportPath);
})();
