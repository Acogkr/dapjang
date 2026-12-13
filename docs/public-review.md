# 공개용 소스 검토

검토일: 2026-12-09 (한국 시간).

## 원본과 공개본

기존 프로젝트는 한 루트 안의 React 화면, vinext/Cloudflare Worker 어댑터, API/AI 모듈, D1 스키마와 마이그레이션으로 구성되어 있었습니다. npm workspaces로 나뉜 모노레포는 아니었습니다. API 키를 프론트엔드에 넣는 구조는 아니며, 서버가 환경변수에서 읽어 OpenAI를 호출합니다.

원본과 운영 자원은 유지한 채 별도 공개용 모노레포를 만들었습니다. 웹은 `apps/web`, 백엔드는 `packages/api`, 공용 코드는 `packages/shared`, DB는 `packages/database`로 나눴습니다. 백엔드에서 Next 헤더 API에 직접 의존하던 인증 조회를 제거하고 Worker가 검증한 요청을 받게 했습니다. 요청별 바인딩은 AsyncLocalStorage로 분리했습니다. 실제 배포 단위는 Worker 하나입니다.

기존 Sites 전용 배포·커넥터, 사용하지 않는 UI 묶음, 과거 QA 문서·개인 기록·이전 Git 이력을 공개본에서 제외했습니다. 공개본은 [Acogkr/dapjang](https://github.com/Acogkr/dapjang)에서 원본과 별도 이력으로 관리합니다. 저장소 생성에는 GitHub CLI를, 소스 업로드에는 GitHub 플러그인을 사용합니다.

## 민감 데이터

| 점검 | 결과 |
|---|---|
| 원본 `.dev.vars` 추적 여부 | 추적되지 않음. 공개본에 복사하지 않음 |
| 기존 Git 17개 커밋의 알려진 키 패턴 검사 | OpenAI·Google secret·GitHub token·개인키 패턴 일치 없음 |
| 원본 배포 설정 | 개인 이메일, Cloudflare 계정/zone ID, D1 ID, Access AUD가 들어 있었음 |
| 공개본의 원본 식별자 재검사 | 원본 계정/zone/D1/AUD/허용 이메일 값 없음. 원본 API 키의 실제 값과도 대조해 일치 없음 |
| 비밀 설정과 로컬 DB | `.gitignore` 적용 확인. 강제로 추적된 비밀 설정은 공개 검사에서 거절 |
| 소스 검사 결과 출력 | 값은 숨기고 파일·분류만 표시 |
| 운영 빌드 | 로컬 계정·가상 AI 코드 제거 및 브라우저 번들의 서버 설정/AI 호출 코드 제외를 검사하도록 구성 |

이는 알려진 패턴과 원본 값에 대한 검사이며 모든 형식의 비밀이나 개인정보를 탐지한다는 보장은 없습니다. Google Client ID와 Cloudflare 자원 ID는 비밀키와 다릅니다. 다만 개인 배포 설정을 재사용하지 않도록 공개 샘플에서는 비웠습니다. Google Client Secret은 Cloudflare Access 공급자 설정에 있으며 이 앱이 직접 저장하지 않습니다.

## 테스트와 실행

- `npm ci`로 설치하는 npm workspaces와 lockfile을 제공합니다.
- `npm run dev`는 로컬 계정·가상 AI·로컬 D1/R2로 실행합니다.
- `npm run dev:live`는 사용자가 직접 넣은 API 키로 호출합니다. 공개본 준비 중 실제 API 호출이나 비용 발생은 하지 않았습니다.
- 단위 테스트의 기본 네트워크 요청은 거절하도록 했습니다. 모의 제공자를 지정하지 않으면 실패합니다.
- `test:smoke`는 고정 루프백 주소와 mock 모드를 확인한 후에만 동작합니다. 실제 AI 실행 모드에서는 거절합니다.
- GitHub Actions는 자격 증명 없이 테스트·타입·린트·빌드·로컬 Worker 검사를 실행하도록 작성했습니다. GitHub 서버에서 워크플로를 실제 실행한 결과는 아닙니다.

## 의존성 보안 검사

초기 `npm audit`는 35건(critical 3, high 14, moderate 17, low 1)이었습니다. Next 16.5.1, React/RSC 19.3.1, vinext 1.4.8, Vite 8.4.2, Cloudflare Vite 1.72.1, Wrangler 4.172.1, Zod 4.6.7로 맞추고 호환 범위의 전이 의존성을 갱신했습니다.

현재 critical/high/low는 0건이며 moderate 8건이 남습니다. 루트 원인은 Drizzle의 `@esbuild-kit` → 구형 esbuild와, vinext의 `@vercel/og` → satori → fflate입니다. 이 수는 전이 의존성 묶음도 포함하며 서로 다른 취약점 8종이라는 뜻은 아닙니다. 경고를 숨기거나 강제 다운그레이드하지 않았습니다. esbuild 개발 서버와 OG 이미지/해당 ZIP 처리를 서비스 기능에서 사용하지 않지만, 잔여 경고는 후속 업데이트 대상입니다. 각 경로의 운영 악용을 모두 재현한 보안 감사는 아닙니다.

Cloudflare Vite 플러그인은 기존 Wrangler 설정을 지원하는 1.x 수정 버전을 사용합니다. `overrides`로 플러그인과 직접 실행하는 Wrangler/Miniflare 버전을 통일했습니다. 향후 플러그인 2.x 전환 시 설정 형식과 빌드·배포 흐름을 별도로 검증해야 합니다.

[esbuild 권고](https://github.com/advisories/GHSA-67mh-4wv8-2f99), [fflate 권고](https://github.com/advisories/GHSA-px8p-9vwx-vf98). 경고 수는 2026-12-09 npm registry의 검사 결과이며 이후 바뀔 수 있습니다.

## 최종 검증

| 검사 | 결과 |
|---|---|
| npm lockfile 기반 깨끗한 재설치 | 통과 (macOS, Node.js 25.8.2) |
| 자동 테스트 | 164개 통과, 실패 0개 |
| TypeScript / ESLint | 통과 |
| Vite/vinext + Cloudflare 빌드 | 통과 |
| 가상 로그인/AI의 운영 번들 제외 | 통과 |
| 운영 빌드 로컬 HTTP | 메인 200, 익명 프로필, 위조 헤더 폐기, Access 미설정 시 보호 API 503 확인 |
| 브라우저 번들의 서버 키 설정/AI 호출 코드 제외 | 통과 |
| 원본 키·개인 배포 식별자 검사 | 일치 없음 |
| 로컬 Worker 통합 | 가상 AI 생성, D1 저장·조회·수정·삭제, R2 내보내기·삭제, 임시 이용권 멱등성, 타 출처 요청 거절 통과 |
| npm audit | critical 0 / high 0 / moderate 8 / low 0 |

로컬 HTTP 메인 화면은 200 응답과 답장 화면 내용을 확인했습니다. 이번 작업은 UI를 전면 재디자인한 것이 아니며, 새 의존성 조합의 전체 브라우저 시각 QA나 실제 Google 자격 증명 입력은 하지 않았습니다. CI는 Node 24/Linux로 작성했으나 그 환경의 원격 실행 결과를 확인한 것은 아닙니다. 빌드에는 라이브러리의 동적 청크/라우트 분류 관련 비차단 안내가 남습니다.

## 배포 전 남는 작업

새 배포에는 본인의 D1/R2/Access 설정과 Worker secret이 필요합니다. Google 로그인은 Access 정책과 Google 테스트 사용자/게시 상태를 함께 설정해야 합니다. 기본 허용 목록을 없애서 누구나 로그인하도록 바꾼 구조가 아닙니다.

임시 이용권은 실제 청구 없는 데모입니다. 실제 판매용 PG 검증은 별도입니다. 새 공개본의 실제 Google 인증 및 운영 AI 호출 검증도 수행하지 않았습니다. 원본 운영 서비스에 이번 의존성/구조 변경을 배포하지 않았습니다.

과거 채팅 등에 노출한 API 키는 폐기·교체해야 합니다. 공개 직전 GitHub secret scanning/push protection을 사용하고 라이선스를 정하세요. 기존 원본 폴더나 상위 출력 폴더를 공개 저장소에 함께 올리지 않습니다.
