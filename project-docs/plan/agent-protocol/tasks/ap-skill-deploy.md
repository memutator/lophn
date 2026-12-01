# ap-skill-deploy

coding agent 배포를 skill × harness × scope × account로 바꾼다. 앱 skill과 lophn 내장 skill이 같은 기록·같은 동기화로 간다. 사람이 Settings › Coding agents에서 고른다. 계정 폴더의 skill 폴더를 진짜 폴더로 바꾼다.

- 단위: ap (wave 2)
- 선행: ap-harness-skills, ap-contacts. harness 등록의 `skills` 칸으로 사본 자리를 풀고, `lophn-files.ts` 규칙으로 표시를 쓴다.
- 소유(이 task만 고친다):
  - `packages/coding-agent/**` (단 `skills/lophn-agent.ts`는 지우지 않는다. `ap-skill-split`이 지운다)
  - `packages/protocol/lophn-agent/skill-settings.ts`
  - `packages/protocol/coding-agent/{coding-agents.ts,harness-accounts.ts}`
  - `packages/core/main/daemon/wiring/{skill-deploy.ts,skill-deploy_test.ts,terminal-agents.ts,apps-delete.ts,apps-delete_test.ts,export-closure.ts,harness-accounts.ts}`
  - `packages/core/folder/settings-export.ts`
  - `packages/core/harness-accounts/**`
  - `packages/core/lophn-agent/extensions/{objects.ts,skills.ts}` (내장 skill read route의 구현)
  - `packages/cli/commands/skill.ts`
  - `packages/shell/renderer/desktop/settings/connections/**`, `packages/design/i18n/catalog/**`
  - `project-docs/flows/areas/{harness.yaml,agents.yaml}`, 해당 `project-docs/flows/tests/*.yaml` 줄
  - `project-docs/architecture/{coding-agent.md,agent-definition.md}` (배포 부분)
- 읽을 것:
  - 계획: `README.md`(정한 것 6·7·8·10·11), `code-facts.md`의 "C.", `harness-skills.md`
  - roadmap: `agent-protocol-skills.md`(정한 것 (사람) 1·2·7, 기술 4)
  - architecture: `coding-agent.md`(지키는 것 13~17, Claude Code·Codex 계정), `agent-definition.md`(배포 층), `approval.md`(누가 묻지 않고 배포하나)
  - `ap-harness-skills`의 보고(확정한 `skills` 칸)
- 계약:
  - 쓰는 것: harness 등록 `skills: {user, project, account_home}`, `packages/protocol/projects/lophn-files.ts`(`ap-contacts`의 lophn이 만든 file 규칙. 사본 폴더의 `.lophn-shared` 표시를 같은 규칙으로 쓴다).
  - 내놓는 것: 배포 기록 `{source, harness, scope, account}`. `source`는 `{kind: "app", app, skill}` | `{kind: "lophn", skill}`, `scope`는 `"user"` | `{project: <project id>}`, `account`는 `"all"` | `"default"` | `<lophn 계정 id>`. 내장 skill read route(이름과 입력·출력을 보고에 적는다). `ap-skill-split`은 새 skill 폴더를 더하기만 하면 그것이 배포할 수 있는 source가 된다.

## 할 일

1. **기록.** `coding-agent.deployed_skills`를 위 모양으로 바꾼다(settings data step, `setting-declarations.ts` 길. 옛 `{app, skill}`은 `{source: app, harness: <hook이 놓인 harness 각각>, scope: user, account: all}`로 옮긴다). `skill-deploy.ts`의 receiver "layer"(global|workspace|agent|harness)는 그대로 두고 harness 쪽 층은 `scope`로 부른다(계획 정한 것 6). 앱 지우기·보관 정리(`apps-delete.ts`), export closure, settings export를 새 모양으로.
2. **명령.** `lophn skill deploy|undeploy <app> <skill> --to harness:<id>[@<scope>][#<account>]`와 lophn 내장 skill용 `lophn skill deploy lophn <skill> --to ...`(꼴은 정해 보고). `skill deployments`가 새 기록을 보인다. 누가 묻지 않고 하나는 지금 규칙(사람만 card 없이, 다른 agent는 card) 그대로.
3. **내장 skill read route.** core가 `packages/core/agent-workspaces/skills/<name>/`의 SKILL.md와 부속 file을 낸다(`appSkills` read가 본보기). lophn agent의 `skill.read`와 같은 원본이다. `harness sync-skills`가 이 route로 lophn source를 읽는다.
4. **동기화.** `sync-skills`가 기록마다 harness 등록으로 자리를 푼다: user scope는 사람 home 기준 `skills.user`, project scope는 그 project의 폴더마다·lophn worktree마다 `skills.project`, 계정은 `account_home`이 있는 harness의 lophn 계정 폴더 기준. 고유 폴더에 쓴다. 표시 `.lophn-shared`를 `{source, release|built-in 판, files}`로 넓힌다. 표시 없는 사람의 폴더는 건너뛴다(지금 규칙). `skill_dir`이 없던 harness도 이제 받는다. 늘 `lophn-agent`를 쓰던 줄(`harness-run.ts:274`)은 기록을 따르게 바꾼다. 동기화를 다시 부르는 때(`terminal-agents.ts` 758-790)에 project 폴더·worktree 바뀜(`StateChanged projects|worktrees`)을 더한다. `harness status`가 harness·scope·계정마다 실제로 쓰는 자리를 보인다.
5. **처음 상태(계획 정한 것 10).** hook을 처음 놓을 때 `lophn-agent-protocol`과 team skill을 그 harness의 user scope·all 계정 기록으로 넣는다. 두 skill 이름은 상수 하나로 두고, 아직 그 skill 폴더가 없으면(`ap-skill-split` 전) 지금의 `lophn-agent` 내용을 같은 이름으로 내 동기화가 끊기지 않게 한다. 이미 hook을 놓은 harness는 data step이 같은 기록을 한 번 넣는다.
6. **계정 폴더(계획 정한 것 11).** `harness-accounts/layout.ts`의 `syncShared`/`linkShared`가 `skills`를 통째 link하지 않고, 진짜 폴더 안에 기본 폴더의 항목마다 link를 두고 lophn 사본은 계정마다 둔다. 이미 있는 계정 폴더는 `harness-accounts` wiring의 새 data step으로 옮긴다.
7. **화면.** Settings › Coding agents에 skill을 고르는 칸: source(앱 skill·lophn skill) × harness × scope(user, project 고르기) × 계정(all, default, 계정마다). 고르는 순서는 skill → harness 체크 → scope 기본 user → 계정 기본 all. 지금 화면 component와 i18n catalog를 쓴다. wireframe이 있으면 그것을 옮긴다(`ui-design` skill).
8. flows와 `coding-agent.md`·`agent-definition.md`(배포) 문서.

## 끝남

- `npm run check:full`이 통과한다. `boot.sh`로 core가 두 번 뜬다. `npm run wireframes`가 된다.
- 위험 test:
  - "배포를 취소하면 표시가 있는 우리 사본만 지우고, 같은 이름의 사람 폴더는 남는다"(지금 test를 새 자리로)
  - "기록이 비었거나 새 ledger·새 settings일 때 sync는 아무 폴더도 지우지 않는다"(이슈 `orphan-sweep-deleted-by-absence`)
  - "계정 폴더 data step 뒤에도 사람이 기본 폴더에 둔 skill이 계정에서 보인다"
  - "옛 `{app, skill}` 기록이 data step 뒤 같은 harness들에 계속 배포된다"
- 남지 않음: 옛 기록 모양을 읽는 곳이 0줄이다(보고에 grep 명령과 결과).

## 보고

brief-template "보고" 꼴. 특히: 기록 모양, `--to` 꼴, 내장 skill read route, 등록할 것, 화면 page 이름.

## (lead가 더함)

- `packages/coding-agent/harnesses/skill-copies.ts`의 자기 표시 상수 `SHARED_SKILL_MARKER`를 지우고 `packages/protocol/projects/lophn-files.ts`의 `SHARED_MARKER`를 쓴다(`ap-contacts`가 둔 규칙 하나).
- harness별 md는 평평한 `packages/core/agent-workspaces/skills/deploy-skill/harness-<id>.md`다(`skill.read`가 하위 폴더를 읽지 않는다). 내장 skill read route도 SKILL.md 옆의 평평한 file을 낸다.
- `ap-harness-skills`가 `runHarnessSyncSkills`에 둔 임시 `COPY_RECEIVERS`(claude, codex, opencode, pi, plugin)를 배포 기록으로 바꾸고 지운다. 그때까지 pi는 자기 폴더와 공용 폴더 둘에서 `lophn-agent`를 본다.
- `account_home`의 뜻: 그 env가 있으면 harness가 `user` 대신 `$ENV/skills`를 읽는다. lophn 계정 폴더 배포는 그 계정 폴더 기준 `skills/`다.
- `harness status`의 `skill` 값이 25개 harness 모두 `unchanged`/`missing`으로 나온다(전에는 21개가 `not_supported`). Settings 화면이 이 값을 어떻게 그리는지 보고 맞춘다.
