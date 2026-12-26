# 수험서 All in One 대시보드 — Claude 작업 규칙

정적 HTML/JS 대시보드. `main`에 push하면 Vercel이 자동으로 배포한다. 프로젝트 구조와 작업 이력은 [task.md](task.md), [PROJECT_SUMMARY.md](PROJECT_SUMMARY.md)에 있다.
이 파일에는 여러 PC에서 작업할 때도 지켜야 할 **사용자 결정 규칙**과 **자동화 구성**을 적는다. 규칙이 바뀌면 여기를 고친다.

## 여러 PC에서 작업할 때
- 작업을 시작하기 전에 `git pull`, 끝나면 커밋하고 push한다. 메인 PC의 예약 작업이 화요일·목요일·매달 1일에 `books_data.js`를 고쳐 push한다. 특히 목요일 작업은 줄 순서를 크게 바꾼다.
- 예약 작업은 **메인 PC 한 곳에서만** 돌린다. 다른 PC에 같은 예약 작업을 만들지 않는다(중복 등록·push 충돌).
- `.claude/`는 `.gitignore` 대상이다. 메인 PC에는 Edit/Write 때마다 작업 트리 전체를 자동 커밋·push하는 훅이 있지만, 다른 PC에는 없으므로 직접 커밋해야 한다.
  - 훅이 있는 PC에서는 스크립트 테스트나 dry-run 결과물을 저장소 안에 둔 채 Edit/Write를 쓰지 않는다. 그대로 배포된다(2026-11-09 사고).
  - 데이터를 쓰는 테스트는 저장소 밖 복사본에서 한다.
- 로컬 미리보기: `powershell -ExecutionPolicy Bypass -File server.ps1` (기본 포트 3000). 로컬에서는 `api/*`가 404를 내는데 정상이다.
- 스크립트를 실행하려면 Node.js 18 이상이 필요하다(내장 `fetch` 사용).

## 수험서 데이터 (`books_data.js`의 `REAL_BOOKS`)
- 자격증마다 `베스트` 5권, `추천` 5권 순서로 줄을 놓는다. 화면은 이 태그와 `reviews`·`rating`으로 카드 10장을 고른다([app.js](app.js)의 `renderBooks`).
- 교보문고에서 실제로 확인한 도서만 등록한다. 존재하지 않거나 확인하지 못한 도서·URL은 넣지 않는다.
- 표지는 `imageUrl: KB('<ISBN>')`처럼 **ISBN**으로만 만든다(교보 S코드를 넣으면 플레이스홀더가 나온다). 교보 표지가 플레이스홀더(정확히 34,150바이트)면 `imageUrl: null`로 둔다.
- 링크는 `pageUrl: 'https://product.kyobobook.co.kr/detail/<S코드>'`로 쓴다.
- 평점은 교보 10점 만점을 2로 나눈 **5점 만점**으로 넣는다(10.0을 그대로 넣던 과거 버그가 있었다).
- `hasEbook`은 확인된 경우에만 true/false로 넣고, 모르면 넣지 않는다.
- **전자책은 그 종이책 판의 전자책만 단다.** 종이책 상세페이지에 나온 전자책 코드 중, 전자책 페이지가 다시 그 종이책(S코드)을 가리키는 것만 인정한다. 후속판으로 바꿀 때 옛 판의 `hasEbook`·`ebookUrl`은 넘기지 않는다(2026-11-23 결정). 상세페이지와 제목 검색까지 모두 조회에 성공했는데 그 판의 전자책이 없으면 `hasEbook: false`로 확정한다. 신간도 등록한 날 확인해 확정한다(2026-12-06 결정).
- **품절·절판 도서는 삭제하지 않는다.** `saleStatus: '품절'|'절판'`만 달면 화면에 회색 표지와 배지로 나온다(2026-10-26 결정).
- **같은 책의 스프링판(ISBN 다름)은 중복이 아니다.** 출판사가 독자 편의를 위해 따로 만든 상품이므로 일반판과 함께 둔다(2026-11-13 결정).
- **판매중 수험서가 없는 니치 자격증을 다른(관련) 자격증 교재로 채우지 않는다.** 차라리 비워 둔다(2026-10-24 결정).
- **후속판:** 같은 출판사·같은 시리즈의 다음 해 판이 나오면, 기존 판이 아직 판매중이어도 교체한다. 과목·급수·필기/실기가 다르면 교체하지 않는다. 옛 판의 평점·리뷰는 새 판에 넘기지 않는다(2026-10-22 결정).
- **베스트 5**는 교보 **판매량순** 기준으로 고른다. 리뷰가 없어도 잘 팔리면 들어간다. **추천 5**는 나머지 중 평점순으로 고른다(2026-11-09 결정).
- `books_data.js`를 바꾸면 `sw.js`의 `CACHE_NAME` 숫자를 1 올리고, `index.html`의 `books_data.js?v=YYYYMMDDa`를 갱신한다.

## 자동화 (메인 PC의 Claude 데스크톱 예약 작업)
| 언제 | 예약 작업 ID | 스크립트 | 하는 일 |
|---|---|---|---|
| 매주 화 10:00 | `weekly-new-books` | [scripts/add-new-books.js](scripts/add-new-books.js) | 판매량순 상위 20위 안의 미등록 신간을 자격증당 최대 2권, `tags: []`로 추가 → 신간 전자책 확인(`check-books.js --ebooks-only --unknown-only --apply-ebooks`) |
| 매주 목 10:00 | `weekly-book-rankings` | [scripts/refresh-rankings.js](scripts/refresh-rankings.js) | 평점·리뷰 실제 값으로 갱신 → 베스트 5(판매량순)·추천 5(평점순) 태그를 다시 달고 줄 순서 정렬 → 미확인 전자책 확인(`--unknown-only`) |
| 매달 1일 10:00 | `monthly-book-check` | [scripts/check-books.js](scripts/check-books.js), [scripts/apply-successors.js](scripts/apply-successors.js) | 가격 갱신, 품절·절판 `saleStatus` 표시, 전자책 배지·링크를 현재 판에 맞춤(`--apply-ebooks`) → 후속판 교체(`apply-successors.js`, dry-run으로 먼저 검토) → 전자책 다시 대조(`--ebooks-only`) |

- 세 예약 작업 모두 끝에 [scripts/stats.js](scripts/stats.js) `--append <그날 리포트>`로 **등록 현황**(자격증 수, 도서 수, 전자책 수와 지난 커밋 대비 증감)을 리포트 끝에 붙이고 최종 보고에 넣는다(2026-12-06 결정).
- 모든 스크립트가 `reports/`에 리포트를 남긴다. `add-new-books.js`·`refresh-rankings.js`·`apply-successors.js`는 `--dry-run`을 지원한다.
- 신간 등록 필터:
  - 제목에 자격증명이 있어야 한다. 자격증명 바로 앞에 한글이 붙어 있으면 다른 자격증으로 본다('실내건축기사' ≠ 건축기사). 3글자 이하 자격증명은 바로 뒤의 한글도 확인한다.
  - 제목에 수험서 단어(필기·실기·기출·문제·합격…)가 있어야 한다.
  - 제목에 연도가 있으면 올해 이후 판만 받는다.
  - 등록된 책의 다른 연도판이면 추가하지 않고, 월간 점검의 후속판 교체로 넘긴다.
- 예약 작업은 Claude 앱이 켜져 있을 때만 실행된다. 앱이 꺼져 있었으면 다음에 켤 때 실행된다. 메인 PC는 매일 21:50에 자동으로 꺼진다.
- **베스트·추천 갱신은 항상 그 주 신간 등록 뒤에 한다**(2026-11-13 결정). 밀린 화·목 작업이 앱을 켤 때 동시에 실행될 수 있어서:
  - 두 작업은 저장소 밖 잠금 파일 `C:\Users\user\.claude\scheduled-tasks\books-update.lock`(만든 시각 epoch초)을 잡고 일하고, 끝나면 지운다. 잠금이 있으면 기다리고, 2시간 넘은 잠금은 무시한다.
  - 목요일 작업은 3분 기다린 뒤 잠금을 확인하고, 가장 최근 화요일 이후 커밋된 `reports/new-books-*.md`가 없으면 신간 등록부터 실행한다. 그래서 신간 작업은 0권이어도 리포트를 커밋한다.

## 외부 API
- `openapi.q-net.or.kr` 도메인 API는 사용하지 않는다. Vercel에서 항상 타임아웃이 난다. 시험 일정은 `apis.data.go.kr` 경로만 쓴다.
- API 키는 Vercel 환경변수(`GOV_API_KEY`, `ALADIN_TTB_KEY`, `NAVER_CLIENT_ID`/`NAVER_CLIENT_SECRET`)에만 둔다. 소스에 하드코딩하지 않는다.
  - `KUKSIWON_API_KEY`는 Vercel에 없다. `api/kuksiwon-schedule.js`는 그때 `GOV_API_KEY`(공공데이터포털 같은 계정 키)를 쓴다(2026-12-26).
  - 국시원 API 일정은 `certs_data.js`에 수동으로 넣은 일정보다 **새 연도일 때만** 덮어쓴다(`kuksiwon_api.js`). API 갱신이 늦어 그대로 덮으면 2027 일정이 지난 일정으로 밀려났다(2026-12-26).
- 브라우저에서 바로 실행되는 정적 JS(`<script>`로 불러오는 파일)는 환경변수를 못 읽는다. 외부 API를 키와 함께 쓰려면 `api/*.js`(서버리스 함수)에서 호출하고, 정적 JS는 그 `/api/...` 경로만 부르게 한다(`api/exam-schedule.js`·`api/kuksiwon-schedule.js` 참고).
