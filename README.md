# 지각 · 광물 표본 시뮬레이터 (Render 배포용)

## Render 배포
1. 이 폴더의 파일 전체를 GitHub 저장소 루트에 업로드합니다.
2. Render 대시보드에서 **New + → Blueprint**를 선택하고 해당 저장소를 연결합니다.
3. `render.yaml` 설정을 확인하고 배포합니다.
4. 배포 완료 후 생성된 `https://....onrender.com` 주소로 접속합니다.

`index.html`은 `/ws` WebSocket 서버를 사용하도록 설정되어 있습니다. Render의 HTTPS 환경에서는 브라우저가 자동으로 보안 WebSocket(`wss`)에 연결합니다.

## 데이터 보존
`render.yaml`은 `/var/data`에 1GB 영구 디스크를 마운트하고 서버 상태를 `world-state.json`으로 저장합니다. 디스크가 연결되지 않은 임시 실행에서는 재배포/재시작 시 데이터가 초기화될 수 있습니다.

## 로컬 실행
```bash
npm install
npm start
```
그 다음 `http://localhost:3000`으로 접속합니다.

## 참고
- 플레이어 위치/접속자, 채팅, 토지, 가판대, 전시장, 공동 갱도, 지형 변경, 시세, 백업 코드 저장을 위한 기본 WebSocket 서버가 포함되어 있습니다.
- 게임 기능 전체를 실제 다중 사용자 환경에서 검증한 것은 아니므로, 공개 배포 후 친구와 접속해 거래·토지·공동 갱도를 테스트하는 것을 권장합니다.
