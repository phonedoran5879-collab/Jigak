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
