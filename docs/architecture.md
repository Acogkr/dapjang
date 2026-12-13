# 구현 구조

브라우저 → 같은 출처 Worker → 인증 → API → D1 / R2 / OpenAI Responses API 순서입니다.

- `apps/web/app/reply-app.tsx`는 답장, 스타일, 문장 다듬기, 판사 탭과 계정·기록 UI를 묶습니다. 하위 작업 화면은 `components`에 분리되어 있습니다.
- `apps/web/worker/cloudflare.ts`가 유일한 운영 진입점입니다. 인증 검증 후 `/api/*`를 API 패키지로 직접 전달하고, 나머지는 정적 파일과 vinext 화면으로 전달합니다. 기존 Sites 전용 커넥터와 ChatGPT 로그인 종속 코드는 공개용 모노레포에서 제거했습니다.
- `packages/api/src/server.ts`가 입력 검증·계정 소유권·무료 사용량 예약·임시 이용권·저장·환불·요청 ID 재사용을 처리합니다. Node HTTP 서버를 따로 띄우는 Express 구조가 아닙니다.
- `packages/api/src/runtime.ts`는 AsyncLocalStorage로 요청별 Cloudflare 바인딩과 테스트 제공자를 전달합니다. 동시 요청에서 계정/DB/provider가 섞이지 않도록 테스트합니다.
- `packages/api/src/ai.ts`는 서버에서 Responses API를 호출합니다. JSON Schema와 Zod로 출력을 검사하고 인용 근거도 검증합니다. `store:false`, 입력/출력 상한, 실패 시 사용량 환불을 유지했습니다.
- `packages/shared/src`는 API 키 없는 타입·파서·입력 제한·사용량 계산을 공유합니다. 브라우저는 서버 비밀 설정에 의존하지 않습니다.
- `packages/database/src/schema.ts`와 `migrations`는 D1 구조를 정의합니다. 계정, 대화, 작업, 주문, 임시 티켓, 스타일·판사 분석, 수정 문장, 사람, 말투 예시 테이블을 유지합니다.
- R2는 기록 내보내기 파일을 보관합니다. TXT/JSON 가져오기는 브라우저에서 파싱하며 원본 파일을 그대로 업로드하지 않습니다. 캡처 전사는 이미지가 AI로 전송되는 별도 기능입니다.

소스 분리는 완료했지만 웹의 `reply-app.tsx`와 API의 `server.ts`는 여전히 큰 파일입니다. 후속 유지보수에서 기능별 상태 훅과 API 라우트를 분리할 수 있습니다. 실행 가능한 공개본을 먼저 만들기 위해 기존 동작을 크게 다시 설계하지 않았습니다.
