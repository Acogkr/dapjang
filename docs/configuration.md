# 설정과 비밀값 관리

설정을 한 파일에 모으더라도 공개할 샘플과 개인 실값은 분리합니다. 이 저장소는 실제 자격 증명을 자동 수집하거나 프론트엔드로 보내지 않습니다.

| 항목 | 종류 | 저장 위치 |
|---|---|---|
| OPENAI_API_KEY | 비밀 | 로컬 `apps/web/.dev.vars`; 운영 Worker secret |
| OPENAI_MODEL | 일반 설정 | Wrangler vars / 로컬 `.dev.vars` |
| Google OAuth Client ID | 공개 식별자 | Cloudflare Access의 Google IdP 설정; 이 앱에서는 직접 사용하지 않음 |
| Google OAuth Client Secret | 비밀 | Cloudflare Access의 Google IdP 설정; 이 앱에는 복사하지 않음 |
| Cloudflare API Token | 비밀 | Wrangler 로그인 저장소 또는 배포용 GitHub Actions Secret; 소스에는 넣지 않음 |
| CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD | 인증 설정 식별자 | `wrangler.production.local.jsonc` vars |
| CF_ALLOWED_EMAILS | 개인정보 / 접근 정책 | 위 로컬 설정과 Access 정책 |
| Cloudflare account_id / D1 ID / R2 이름 | 자원 식별자 | 위 로컬 설정; API 키와 다르지만 공개 샘플에서는 제거 |
| TOSS_SECRET_KEY | 비밀 | 실제 결제 재개 시 Worker secret; 현재 사용 불필요 |
| TOSS_CLIENT_KEY | 클라이언트 식별자 | 실제 결제 재개 시 설정; 현재 사용 불필요 |
| 대화·이메일·사용량 | 사용자 데이터 | 계정별 D1; 내보내기는 비공개 R2 |

`.env*`, `.dev.vars*`, `*.local.jsonc`, Wrangler 상태·DB·로그는 `.gitignore`에서 제외합니다. 예시 파일은 값 없이 커밋합니다. Vite의 `VITE_` 변수로 서버 키를 넣지 않습니다. 브라우저의 localStorage/sessionStorage나 콘솔에 API 키를 기록하지 않습니다.

운영 인증은 JWT 서명·issuer·audience·만료·이메일 허용 목록을 검사하고 외부에서 보낸 사용자 헤더를 지웁니다. Google Client ID만으로 로그인 검증이 완료되는 구조가 아닙니다. Worker 세션 쿠키에는 Secure/HttpOnly/SameSite 속성을 지정합니다. 사람별 기록·파일은 API에서 소유자를 확인합니다.

공개 CI는 키 없이 검사와 빌드만 실행합니다. 배포 자동화는 추가하지 않았습니다. GitHub Actions에 배포를 추가할 경우 최소 권한의 토큰을 Secrets에 등록하고 fork PR 실행에는 넘기지 마세요.

공식 참고: [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Access JWT 검증](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [Google OAuth 웹 서버](https://developers.google.com/identity/protocols/oauth2/web-server). 이번 세션에서는 문서 사이트 접근이 실패해 현재 페이지 내용 재확인은 하지 못했습니다.
