# object-export-copies

skill 배포 기록 네 자리(전역 설정, harness 설정, workspace의 `extensions.json`, agent 정의)를 "원본의 사본"이라는 참조로 모아, 원본(앱과 그 공개 skill)을 지우거나 보관할 때의 뒷정리가 다른 cascade와 같은 길을 타게 한다. 사본을 받는 곳(lophn agent의 층, harness의 기본 폴더와 계정 폴더마다)을 한 군데에 선언하고, 계정 폴더를 지우면 그 사본이 폴더와 함께 사라지는 것을 그 선언으로 적는다.

- 단위: object-export (wave 3)
- 선행: object-accounts-impact, object-graph-holes. accounts-impact와 `wiring/workspace-reader.ts`를, holes와 `wiring/apps-delete.ts`·`wiring/setting-declarations.ts`를 같이 고친다.
- 소유(이 task만 고친다):
  - `packages/core/main/daemon/wiring/{skill-deploy.ts,skill-deploy_test.ts}` (`strip`을 file 자리 둘의 정리로 좁힌다)
  - `packages/core/main/daemon/wiring/apps-delete.ts` (wave 0이 등록한 정리 `apps.skill-deployments`를 file 자리 둘과 `preview`로 바꾼다)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`scanImpact`의 앱 갈래가 배포 기록의 group을 두 번 세지 않게)
  - `packages/core/lophn-agent/extensions/objects.ts` (새 file. 전역·harness 배포 설정의 참조), `packages/protocol/lophn-agent/skill-settings.ts` (`codingDeployedSkillsSetting` 선언을 옮겨 온다), `packages/core/main/daemon/wiring/setting-declarations.ts` (그 선언을 import로)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md`(skill 배포 층), `coding-agent.md`, `harness-gui.md`, `app-call.md` "보관한 앱과 지우기"(160: 보관은 기록을 두고 사본만 지운다)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "내보내는 길" 표의 skill 배포 줄, 모양 3 "받는 곳의 사정은 받는 곳이 적는다"·"사본은 원본에 기대는 object다", "다른 roadmap과 맞닿는 곳"의 "skill 사본과 hook이 놓이는 자리", 이 계획 README "옮기는 동안 무엇이 지워지고 남는지는 바꾸지 않는다"
  - 조사: `project-docs/plan/object-graph/references.md` "skill 배포"(d1~d4), "계약 바꾸기 요청" 1
  - boundary·module: `boundary-catalog.yaml`의 `agent-workspaces`, `harness-accounts`, `coding-agent-harness-api`, `object-graph`, `module-catalog.yaml`의 `packages/core/terminal-agents`, `packages/core/harness-accounts`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`SettingsReference`, `ObjectCleanup`의 `kind`·`name`·`on: "removed"`·`run`·`preview`), `object-graph-run`의 실행(commit 뒤 지운 object마다 owned 표 → 정리(등록 순서) → 설정 참조 `remove`를 모아 한 번 `settingsUpdate`, 실패한 정리의 다시 하기, `previewObject`가 `on: "removed"` 정리의 `preview`를 group으로 싣는 것), wave 0의 정리 `apps.skill-deployments`(`ctx.objects.cleanup`, `apps-delete.ts`).
  - 내놓는 것:
    - 설정 참조 둘: `lophn-agent.extensions.deployed_skills`, `coding-agent.deployed_skills`(`to: "app"`, `by: "id"`, `on_delete: "cascade"`).
    - file 자리 둘(workspace `extensions.json`(Home 포함)과 agent 정의의 `deployed_skills`)을 거두는 정리 `apps.skill-deployments`(`kind: "app"`, `on: "removed"`, `preview` 있음, 되풀이해도 같은 결과).
    - 지금의 동작(지우면 네 자리를 다 거두고, 보관하면 기록은 두고 사본만 지우며, 되살리면 다시 닿는다)은 바꾸지 않는다. 계약(`declare.ts`, `ports.ts`)은 바꾸지 않는다.
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`(`SKILL_DEPLOYMENT_SETTINGS`. 이름은 이 task가 정한다. `CONFIG_OBJECT_REFERENCES` 옆), `project-docs/flows/areas/app-runtime.yaml`의 `app-delete` steps(commit 뒤 정리의 "skill 배포 네 자리"를 "workspace와 agent 정의의 배포 기록(정리), 전역과 harness의 배포 설정(설정 참조)"으로).

## 할 일

지금 모양(조사 2026-11-29): 기록 네 자리는 `wiring/skill-deploy.ts`의 `createSkillDeployments(ctx)`(139-559)가 `read`(165-181)·`write`(183-229)로 다룬다. 값은 모두 `{ app, skill }` 목록이고 `app`은 앱 id다. 앱을 지우면 `strip(app, log)`(495-547)이 모든 자리(전역, harness, Home, 모든 project와 앱, 모든 agent)를 돌며 그 앱 줄을 걸러 다시 쓰고, wave 0이 그것을 정리 `apps.skill-deployments`로 commit 뒤에 부른다. 보관하면 기록은 그대로고 `entries()`(318-421)가 앱마다 `archived`를 달아 `list`(`provided && !archived`, 461)·`receivers`(473-493, active만)·`reaching`(232)이 보관한 앱을 빼므로 아무에게도 닿지 않는다. lophn agent에는 사본이 없다(기록이 session 때 active release의 skill을 가리킨다, `skill-settings.ts:12-14`). harness의 사본은 `lophn harness sync-skills`(`coding-agent/local/harness-run.ts`)가 `<home>/<skill_dir>`에 쓰고 지우며, `terminal-agents`가 `apps` StateChanged와 배포 설정의 바뀜에 그것을 다시 돌린다. harness 계정 폴더는 `skills` 폴더를 사람의 기본 폴더에 link로 잇는다(`harness-accounts/layout.ts:1-4, 623`): 계정 폴더마다의 사본은 없다. 근거: roadmap 모양 3, references.md d1~d4.

1. 설정 자리 둘을 설정 참조로 선언한다. 근거: roadmap 모양 3 "사본은 원본에 기대는 object다"(원본을 지울 때의 뒷정리가 다른 cascade와 같은 길을 탄다), 지금 `strip`의 `global`·`harness` 층.
   - `packages/protocol/lophn-agent/skill-settings.ts`: `wiring/setting-declarations.ts:31-38`의 `codingDeployedSkillsSetting`(key `CODING_DEPLOYED_SKILLS_SETTING_KEY`, `declareSetting`은 `protocol/config/declaration.ts:88`)을 여기로 옮기고 `setting-declarations.ts`와 `skill-deploy.ts`는 import한다.
   - `packages/core/lophn-agent/extensions/objects.ts`(새 file): `SKILL_DEPLOYMENT_SETTINGS: ObjectDeclarations = { settings: [...] }`. `lophn-agent.extensions.deployed_skills`(`globalDeployedSkillsSetting`, `extensions/settings.ts:42-52`)와 `coding-agent.deployed_skills`(옮긴 선언). 둘 다 `to: "app"`, `by: "id"`, `on_delete: "cascade"`, `find`는 그 앱의 줄 수, `remove`는 그 앱 줄을 거른 목록 한 줄(바뀔 때만).
2. file 자리 둘은 commit 뒤 정리로 남긴다. 근거: README "옮기는 동안 무엇이 지워지고 남는지 바꾸지 않는다"(lead 결정: 지우기가 되돌아가도 보관한 앱의 배포 기록을 잃지 않는다), declare 계약 `ObjectCleanup`(file은 commit 뒤 main thread에서).
   - `wiring/skill-deploy.ts`: `strip`을 file 자리 둘만 도는 `stripFiles(app): Promise<{ failed: string[] }>`(Home의 `extensions.json`, 모든 project와 앱의 `extensions.json`, 모든 agent 정의. 지금 `strip`의 그 층 그대로, 못 거둔 자리는 `failed`에)와 `countFiles(app): Promise<number>`(그 앱 줄을 가진 자리의 수)로 바꾼다. 설정 층 둘은 1이 맡으므로 뺀다. `SkillDeployments` type과 머리 주석(1-4)을 맞춘다.
   - `wiring/apps-delete.ts`의 정리 `apps.skill-deployments`: `run(id)`은 `stripFiles(id)`이고 `failed`가 있으면 그 자리를 담은 `unavailable`(다시 하기에 오른다), `preview(id)`는 `countFiles(id)`가 0보다 크면 `{ label: "skill deployments in workspaces and agent definitions", count }`, 아니면 null. 등록 순서(`apps.desired` 뒤, `apps.folder` 앞)는 그대로다: 앱 자기 workspace의 `extensions.json`은 앱 폴더와 같이 지워지지만 그 앞에 걸러도 같다.
   - Home은 새 꼴이 필요 없다: 정리가 자리를 스스로 돈다(references.md 계약 바꾸기 요청 1이 풀린다).
3. 보관의 규칙은 지금 자리에 둔다. 설정 참조(`SettingsReference`)에는 `on_archive` 칸이 없고 file 자리는 참조가 아니라 정리라 선언에 보관 정책을 적지 않는다. "보관한 앱의 배포는 아무에게도 닿지 않고 되살리면 다시 닿는다"는 네 자리 모두 `skill-deploy.ts`의 읽기(`entries()`의 `archived`, `list`·`receivers`·`reaching`)가 지키고, harness 사본은 `sync-skills`가 그 읽기로 맞춘다. `skill-deploy.ts` 머리 주석에 이 한 줄을 적는다. 근거: `app-call.md` 160, lead 결정.
4. `wiring/workspace-reader.ts`의 `scanImpact` 앱 갈래: wave 0이 `immediate`를 preview group에서 만들며 설정 참조 group을 "N settings entries that point to it"로, 그 밖의 kind 없는 group을 "App data"로 센다. 1의 설정 참조 둘과 정리 `apps.skill-deployments`의 group은 그 셈에서 빼고 지금의 받는 곳 줄(`receiversOf`·`receiverPlaces`, 127-180, "receive its skills (they lose them)")과 `declared`의 `skill_deployment`(`skillDeploymentRef`, 183-198)를 그대로 둔다. 근거: 지금 확인 창이 보이는 것을 바꾸지 않는다(roadmap 정한 것 5), wave 0 정한 것 6.
5. test(`write-test`: 데이터를 잃는 규칙). `wiring/skill-deploy_test.ts`의 "always 배포는 그 workspace 층에만 쓰고, 앱을 지우면 모든 자리의 배포가 거두어진다"(415, 450의 `deployments.strip`)의 지우기 반을 그래프의 commit 뒤 실행으로 돌린다: registry는 `SKILL_DEPLOYMENT_SETTINGS`와 앱 kind 가짜 선언, `createObjectGraphMain`에 `apps.skill-deployments` 정리를 등록하고 `after_commit`에 그 앱의 `removed`를 실은 결과를 writer로 지나게 한다. 단정은 그대로다(네 자리 모두에서 그 앱만 빠지고 다른 앱의 기록은 남는다). "앱을 보관하면 배포 기록은 남고 아무에게도 닿지 않으며, 되살리면 다시 닿는다"(513)는 그대로 선다.

정한 것:

1. workspace `extensions.json`(Home 포함)과 agent 정의의 배포 기록은 commit 뒤 정리다(lead 결정): 지금 `strip`이 commit 뒤라 지우기의 tx가 되돌아가도 기록이 남는다. file 참조로 tx 안에서 거르면 그 경우 보관한 앱의 배포를 잃는다. 그래서 `FileReference`의 꼴은 바꾸지 않는다.
2. 설정 자리 둘은 설정 참조다: 계약의 설정 참조가 이미 commit 뒤 main에서 돌고 미리 보기에 오른다. 정리 하나에 넷을 다 두지 않는 까닭은 설정이 선언으로 보이면 고아 찾기(`object-graph-holes`의 `targets`)와 check가 같은 길로 보기 때문이다.
3. 받는 곳을 새로 선언하지 않는다: harness마다의 자리는 `protocol/coding-agent/harness-adapter.ts`의 `skill_dir`(home 기준, 넷)이 이미 한 군데에 적고, 계정 폴더는 `skills`를 기본 폴더에 link로 이어 따로 받는 곳이 아니다(계정 폴더를 지우면 link만 없어지고 사본은 기본 폴더에 남는다). lophn agent에는 사본이 없다. 그래서 skeleton의 `harness-adapter.ts`, `harness-accounts/layout.ts`, `terminal-agents/skill-sync.ts`는 소유에서 뺐다. harness의 사본 file은 지금처럼 `sync-skills`가 기록에서 맞춘다.
4. skill kind와 skill 본문의 언급(references.md 13d, g8)은 선언하지 않는다: 배포 기록은 앱을 가리키고 skill을 가리키지 않으며, 본문 언급은 글 검색이라 `scanImpact`의 `mentioned`가 이미 follow-up을 만든다. 선언으로 옮겨도 읽는 곳이 없다.
5. 두 설정 참조는 한 file(`lophn-agent/extensions/objects.ts`)에 둔다: 값의 꼴이 같고 쓰는 길이 `skill-deploy.ts` 하나다. harness 설정의 선언은 module이 import할 수 있게 protocol로 옮긴다(key 상수와 schema가 이미 거기 있다).
6. Home의 `memory.md`는 적을 것이 없다: `agent-memory-entries`가 file을 없애 ledger의 global 범위가 되었다(그 범위는 주인이 없다).

## 끝남

- `npm run check`가 통과한다.
- 위험 test: "앱을 지우면 네 자리(전역 설정, harness 설정, Home·project·앱의 extensions.json, agent 정의)에서 그 앱의 배포만 빠지고 다른 앱의 배포는 남는다"(`skill-deploy_test.ts`, 그래프의 commit 뒤 실행으로), "앱을 보관하면 배포 기록은 남고 아무에게도 닿지 않으며, 되살리면 다시 닿는다"(그대로).
- 남지 않음: `grep -rn "\.strip(\|deployments_not_stripped" packages tests --exclude-dir=dist`가 0줄이다. `grep -rn "codingDeployedSkillsSetting = declareSetting" packages/core`가 0줄이다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check(돌린 test file)
- 등록할 것: 위 "등록할 것" 줄. 계획 끝의 `agent-definition.md`(배포 기록을 앱 지우기가 거두는 자리)
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄
- 계약 바꾸기 요청: 없어야 한다
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
