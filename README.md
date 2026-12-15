# 지각(地殼) 온라인 서버 — Render 배포 안내

이 폴더 그대로 GitHub 저장소에 올린 뒤 Render에서 배포하면, 같은 게임이 온라인 모드로 동작합니다
(플레이어 표시·채팅, 가판대 실시간 거래, 공용 시세, 토지 소유권·채굴권·소유권 이전, 전시장 방문).

1. 이 폴더(index.html, server.js, package.json, render.yaml)를 새 GitHub 저장소에 올립니다.
2. Render → New → Blueprint(또는 Web Service) → 저장소 선택.
   - Build Command: `npm install`  /  Start Command: `npm start`
   - 환경변수 `WORLD_SEED`: 모든 플레이어가 공유할 월드 시드(예: 지각-온라인)
3. 배포가 끝나면 `https://<서비스이름>.onrender.com` 으로 접속합니다. 타이틀 화면에 "온라인 서버에서 실행 중"이 뜨면 정상입니다.

참고
- 무료 플랜은 15분간 접속이 없으면 잠들고, 디스크가 재배포 시 초기화됩니다. 거래·토지 기록을 오래 보존하려면 Render 유료 Persistent Disk를 붙이고 `DATA_FILE=/var/data/data.json` 을 지정하세요.
- 각 플레이어의 표본·돈은 각자 브라우저에 저장됩니다(설정 → 백업 코드로 이동 가능). 서버는 시세·토지·가판대·전시장 공개본을 관리합니다.
- index.html을 수정했다면 이 폴더의 index.html도 같이 교체하세요.

## 8자리 백업 코드
- 플레이어마다 8자리 코드가 자동 발급됩니다(설정 화면에 표시). 저장할 때마다 최신 상태가 서버(`data.json`의 backups)에 올라갑니다.
- 다른 기기에서 타이틀 화면의 "백업 코드로 불러오기"에 코드를 넣으면 가장 최근 저장본이 복원됩니다.
- Render 무료 플랜은 재배포·휴면 시 디스크가 초기화될 수 있으니, 오래 보관하려면 Render Disk(유료)를 `/opt/render/project/src/server` 등에 붙이거나 `DATA_FILE` 경로를 디스크로 지정하세요.

## 토지·치안 시스템 (서버가 관리)
- 땅 이름, 보안 시설(센서·사이렌·카메라) 상태, 다른 플레이어에게 보이는 기지 시설물, 무단 갱도, 출입 금지 목록, 전과, 수감 시간을 `data.json`에 저장합니다.
- 벌금·수감은 대상이 오프라인이어도 다음 접속 때 적용되고, 수감 시간은 접속하지 않아도 흐릅니다.


## 구글 로그인 + 영구 저장 (Supabase)
설정하면: 타이틀에 「Google로 로그인」 버튼이 생기고, 세이브가 계정에 저장되어 어느 기기에서든 이어집니다.
서버의 월드(땅·연합·랭킹·신종·시세)도 Supabase에 저장되어 Render가 잠들거나 재배포돼도 사라지지 않습니다.
설정하지 않으면 지금처럼 로그인 없이 동작합니다.

1. supabase.com → New project 생성.
2. SQL Editor → `supabase.sql` 내용을 붙여넣고 Run.
3. Google Cloud Console → API 및 서비스 → OAuth 동의 화면(외부) 작성 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹 애플리케이션)
   - 승인된 리디렉션 URI: `https://<프로젝트ID>.supabase.co/auth/v1/callback`
4. Supabase → Authentication → Sign In / Providers → Google 사용 → 3의 클라이언트 ID / 보안 비밀번호 입력.
5. Supabase → Authentication → URL Configuration
   - Site URL: `https://<서비스이름>.onrender.com`
   - Redirect URLs에도 같은 주소 추가.
6. Supabase → Project Settings → API(키): Project URL, anon(public) 키, service_role 키 복사.
7. Render → 서비스 → Environment에 추가 후 재배포:
   - `SUPABASE_URL` = Project URL
   - `SUPABASE_ANON_KEY` = anon 키
   - `SUPABASE_SERVICE_KEY` = service_role 키 (**절대 공개 금지** — 서버에서만 사용)

참고
- 처음 로그인하면 그 기기의 기존 세이브가 계정에 연결·업로드됩니다. 다른 기기에서 같은 계정으로 로그인하면 그 세이브를 불러옵니다(더 최근 것이 우선).
- 구글 계정에 연결된 캐릭터는 그 계정으로 로그인해야 온라인에 접속할 수 있습니다(캐릭터 도용 방지).
- 구글 로그인은 Render 주소로 접속한 게임에서만 동작합니다(claude.ai 미리보기에서는 버튼이 나타나지 않음).

### 추가 환경변수
- `SUPABASE_GOOGLE=1` : 타이틀에 「Google로 로그인」 버튼도 표시(이메일 인증 코드 로그인은 항상 표시).
- `CONTACT_EMAIL` : 개인정보처리방침(/privacy)에 표시할 문의 이메일.
- `GOOGLE_SITE_VERIFICATION` : Google Search Console 「HTML 태그」 인증의 content 값 → 게임 첫 페이지에 자동 삽입.
- `GOOGLE_SITE_FILE` : Search Console 「HTML 파일」 인증 파일 이름(예 google1234abcd.html) → 그 주소로 자동 응답.
- 공개 페이지: `/privacy` (개인정보처리방침), `/terms` (이용약관). 첫 화면 아래에 링크가 있습니다.
