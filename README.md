# 답장

대화를 읽고 답장 세 가지를 제안하는 웹 서비스입니다. 문장 다듬기, 상대의 대화 스타일 분석, 갈등의 근거를 비교하는 AI 판사를 제공합니다. 웹의 흰 배경·검정 글자·파란색 디자인과 현재 기능을 옮긴 공개용 소스입니다.

기말 프로젝트의 소스와 [17장 발표자료 PPTX](presentation/Dapjang-Final.pptx)를 함께 제공합니다. 중간 프로젝트는 [Sign Korean](https://github.com/Acogkr/sign-korean) 저장소에서 별도로 관리합니다.

## 실행

Node.js 24.13 이상(24 권장)과 npm이 필요합니다. Cloudflare 계정이나 API 키 없이 시작할 수 있습니다.

```sh
npm ci
npm run dev
```

http://127.0.0.1:5182 에 접속합니다. 로컬 D1 마이그레이션을 자동 적용하며, 로컬 계정과 **가상 AI 응답**으로 입력·생성·저장·기록·임시 이용권을 테스트합니다. 상단에 개발 모드를 표시합니다. 이 모드는 실제 분석 성능을 검증하지 않습니다. 개발 서버는 루프백 주소에만 바인딩하며 외부 호스트 요청에 로컬 계정을 주지 않습니다.

실제 AI 호출이 필요하면 아래처럼 실행합니다. 호출 비용이 발생하며, 이 공개용 프로젝트를 준비하면서 실제 API 요청은 하지 않았습니다.

```sh
cp apps/web/.dev.vars.example apps/web/.dev.vars
# 위 파일의 OPENAI_API_KEY에 본인의 키를 입력합니다.
npm run dev:live
```

`dev`는 실키가 있어도 가상 응답만 사용합니다. `dev:live`만 실제 제공자를 사용합니다. 원본 운영 앱의 키·DB·기록은 이 폴더에 복사하지 않았습니다.

## 구조

```text
apps/web/                 React 화면, CSS, Vite/vinext, Worker 진입점
packages/api/src/         API, AI 호출·검증, 로그인 검증, 사용량, R2 내보내기
packages/shared/src/      화면과 서버 공용 타입·제약·대화 파서
packages/database/        Drizzle 스키마와 D1 마이그레이션
scripts/                  로컬 실행·배포 설정 검사·공개 전 검사
tests/                   단위·SQLite 통합·인증·동시성 테스트
```

npm workspaces 모노레포입니다. 웹과 API 소스는 분리하고, 운영에서는 Worker 하나로 같은 출처에서 제공합니다. `/api/*`는 Worker가 먼저 인증한 뒤 API로 전달합니다. 웹 전용 서버와 별도 API URL/CORS 설정이 필요하지 않습니다. 백엔드 패키지는 React나 Next에 의존하지 않습니다.

## 검증

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm run security:check
npm run audit
npm run check
# 개발 서버를 실행한 별도 터미널에서:
npm run test:smoke
```

단위 테스트는 실제 OpenAI·Google·운영 Cloudflare를 호출하지 않습니다. API 통합 테스트는 SQLite와 격리된 가상 R2를 사용합니다. `test:smoke`는 로컬 개발 서버에서 생성→기록 조회→수정→R2 내보내기→시험 기록 삭제를 검사합니다. 원격 주소에는 실행하지 않습니다.

## 인증과 설정

현재 로그인은 **Google → Cloudflare Access → Worker JWT 검증**입니다. Google OAuth Client ID/Client Secret을 앱 코드가 직접 읽는 구조가 아닙니다. 두 값은 Cloudflare Access의 Google 공급자 설정에 등록합니다. 이 프로젝트의 배포 설정에는 Access 팀 도메인·AUD·허용 이메일만 필요합니다. Client ID는 공개 식별자이고 Client Secret은 비밀값입니다.

[설정값 보관 위치](docs/configuration.md), [백엔드·웹 구조](docs/architecture.md), [공개 전 검토 결과](docs/public-review.md)를 참고하세요.

## 운영 배포

`apps/web/wrangler.production.example.jsonc`를 `wrangler.production.local.jsonc`로 복사해 본인의 Worker·D1·R2·Access 정보를 입력합니다. 실제 설정은 Git에서 제외됩니다. `routes`의 도메인 연결도 이 로컬 설정에만 추가합니다. JSONC 확장자지만 배포 검사 스크립트와 호환되도록 주석 없는 JSON으로 작성합니다.

```sh
npx wrangler login
npm run deploy:check
npm run db:migrate:remote
# Worker가 등록되어 있어야 합니다. 프로젝트 루트에서 실행:
npx wrangler secret put OPENAI_API_KEY --config apps/web/wrangler.production.local.jsonc
npm run deploy
```

처음 Worker를 등록할 때는 `npm run deploy`로 비공개 API가 503으로 차단되는 상태를 배포한 뒤 secret을 등록하고 다시 배포합니다. Access는 `/auth/login`을 보호하도록 구성합니다. Google 정책의 테스트 사용자와 Access 정책의 허용 이메일도 본인 배포에 맞춰 설정해야 합니다. 로컬 가상 로그인/AI 코드는 운영 빌드에서 제거됩니다. 운영 배포·실제 Google 로그인 검증은 별도 작업입니다.

매일 한국 시간 기준 무료 5회이며 사용량과 잔액은 계정별 D1에 저장합니다. 현재 충전은 **실제 결제 없는 임시 이용권 발급**이며 100회/3,000원 표시는 데모입니다. 실제 판매용 PG 연동이 완료된 서비스로 보아서는 안 됩니다.

## GitHub 공개

공개 저장소는 [Acogkr/dapjang](https://github.com/Acogkr/dapjang)입니다. 이 폴더의 소스만 별도 이력으로 관리합니다. 상위 `outputs`, 원본 `reply-app`, 과거 QA 자료와 원본 Git 이력을 함께 올리지 마세요. `npm run security:check`는 알려진 키 형식·개인 경로·추적 중인 로컬 설정을 검사하며, 모든 비밀을 탐지하는 보장은 없습니다. GitHub의 secret scanning/push protection도 함께 사용하세요. 과거 채팅 등에 노출된 API 키는 공개 여부와 별개로 폐기·교체해야 합니다.

라이선스는 저장소 소유자가 정한 뒤 추가하세요. 포함된 외부 UI 및 라이브러리의 라이선스는 유지해야 합니다. 사용하지 않는 외부 UI 묶음과 Sites 전용 도구는 공개본에서 제거했습니다.
