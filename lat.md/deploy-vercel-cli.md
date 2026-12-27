# 운영 배포 절차 (자동 배포 2026-12-27, Vercel CLI 2026-11-30)

2026-12-27 에 Vercel 프로젝트 `pokemon-quiz` 를 GitHub `semi0x3b/PokeAdventure` 에 연결했다. **main 에 머지하면 바로 운영(pokemon-quiz-bay.vercel.app)에 나간다.** 머지가 곧 배포이므로 사용자 승인을 받고 머지한다. 다른 브랜치에 올리면 미리보기만 만들어진다.

머지한 뒤 확인:

1. 머지 커밋에 Vercel 상태가 성공으로 붙었는지 본다(`gh api repos/semi0x3b/PokeAdventure/commits/<커밋>/status`).
2. 운영 `/precache-manifest.js` 의 `APP_REVISION`·`APP_VERSION` 이 그 커밋을 `node tools/build.mjs` 로 빌드한 값과 같은지 본다. 로그인하거나 기록을 만들지 않는다.
3. 다르면 배포가 실패했거나 연결이 풀린 것이다. Vercel 의 배포 기록을 보고, 급하면 아래 CLI 로 낸다. 되돌릴 때는 Vercel 의 이전 배포로 되돌리거나 되돌리는 PR 을 머지한다.

## 손으로 내기 (자동 배포가 안 될 때, Vercel 로그인 필요)

1. 머지 직전 `git fetch` 로 main 을 다시 받는다. 운영의 `/precache-manifest.js` `APP_REVISION` 이 지금 main 을 `node tools/build.mjs` 로 빌드한 값과 같은지 대조한다. 다르면 아직 운영에 안 나간 머지가 있다는 뜻이니 멈추고 확인한다.
2. PR 을 머지한다(merge commit).
3. 머지 커밋만 깨끗이 꺼낸다: `git archive <머지 커밋> | tar -x -C <빈 폴더>`. 그다음 `.vercel/project.json` 을 `~/workspace/PokeAdventure/.vercel/` 에서 복사한다(프로젝트 id 만 있고 토큰은 없다). 작업 중인 체크아웃에서 바로 내지 않는다(커밋 안 된 파일이 섞인다).
4. 그 폴더에서 `CI=1 npx vercel@68 deploy --prod --yes < /dev/null` 를 실행한다. 빌드는 Vercel 이 `npm run build`(vercel.json)로 한다. 로그인이 안 돼 있으면 멈추고 알린다. 토큰·환경변수 값은 출력하지 않는다.
5. 운영 `/precache-manifest.js`의 `APP_REVISION`과 `APP_VERSION`이 머지 커밋의 빌드 리비전과 버전에 각각 일치하는지 본다. 로그인 없이 정적 응답을 읽고, curl이 Vercel 보안 확인(403)으로 막히면 Aside에서 같은 경로를 요청한다. 운영에서는 로그인하거나 기록을 만들지 않는다.

- npx 가 처음 받을 때 몇 분 걸리고 입력을 기다리며 멈출 수 있다. 그럴 때는 `< /dev/null` 와 `CI=1` 을 붙인다. 이미 받아 둔 CLI 는 `~/.npm/_npx/*/node_modules/vercel/dist/vc.js` 에 있다.
- 미리보기(운영 전 확인, 2026-12-12): 3번처럼 PR 커밋을 꺼낸 폴더에서 `--prod` 없이 `CI=1 npx vercel@68 deploy --yes < /dev/null`. 미리보기는 Vercel 보호가 걸려 Aside 로 열면 접근 요청 화면에서 멈춘다(요청하지 않는다). `npx vercel@68 curl <미리보기 주소>/precache-manifest.js` 로 리비전·버전과 바뀐 파일 해시를 같은 커밋의 로컬 빌드와 대조하고(`index.html` 은 Vercel 피드백 스크립트 한 줄이 더 붙는다), 화면은 그 빌드 결과물을 localhost 에 띄워 본다.
