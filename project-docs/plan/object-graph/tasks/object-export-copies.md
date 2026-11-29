# object-export-copies

skill 배포 기록 네 자리(전역 설정, harness 설정, workspace의 `extensions.json`, agent 정의)를 "원본의 사본"이라는 참조로 모아, 원본(앱과 그 공개 skill)을 지우거나 보관할 때의 뒷정리가 다른 cascade와 같은 길을 타게 한다. 사본을 받는 곳(lophn agent의 층, harness의 기본 폴더와 계정 폴더마다)을 한 군데에 선언하고, 계정 폴더를 지우면 그 사본이 폴더와 함께 사라지는 것을 그 선언으로 적는다.

- 단위: object-export (wave 3)
- 선행: object-accounts-impact. 둘 다 `wiring/workspace-reader.ts`를 고친다.
- 소유(이 task만 고친다):
  - `packages/core/main/daemon/wiring/{skill-deploy.ts,skill-deploy_test.ts}`
  - `packages/core/main/daemon/wiring/apps-delete.ts` (wave 0이 등록한 skill 배포 거두기 정리를 사본 참조로 바꾼다)
  - `packages/core/main/daemon/wiring/workspace-reader.ts` (`skill_deployment` 영향 조회와 받는 곳 이름)
  - `packages/core/lophn-agent/extensions/{settings.ts,objects.ts}` (`objects.ts`는 새 file. 전역 배포 설정의 사본 참조)
  - `packages/protocol/lophn-agent/skill-settings.ts`
  - `packages/core/terminal-agents/skill-sync.ts`
  - `packages/core/harness-accounts/layout.ts` (계정 폴더가 받는 곳)
  - `packages/protocol/coding-agent/harness-adapter.ts` (harness마다 `skill_dir`)
- 읽을 것:
  - architecture: `project-docs/architecture/agent-definition.md`(skill 배포 층), `coding-agent.md`, `harness-gui.md`, `app-call.md` "보관한 앱과 지우기"(보관은 사본만 지운다)
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "내보내는 길" 표의 skill 배포 줄, 모양 3 "받는 곳의 사정은 받는 곳이 적는다"·"사본은 원본에 기대는 object다", "다른 roadmap과 맞닿는 곳"의 "skill 사본과 hook이 놓이는 자리"
  - boundary·module: `boundary-catalog.yaml`의 `agent-workspaces`, `harness-accounts`, `coding-agent-harness-api`, `approvals`, `module-catalog.yaml`의 `packages/core/approvals`(앱 skill 배포는 core/main의 skill-deploy가 한다), `packages/core/terminal-agents`, `packages/core/harness-accounts`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴(`SettingsReference`, `ObjectCleanup`의 `on: "removed" | "archived" | "restored"`, kind `skill`), `object-graph-run`의 실행.
  - 내놓는 것: 사본 참조와 받는 곳의 선언. 지금의 동작(지우면 네 자리를 다 거두고, 보관하면 기록은 두고 사본만 지우며, 되살리면 다시 닿는다)은 바꾸지 않는다.
- 등록할 것(lead가 고친다): `packages/core/main/daemon/object-declarations.ts`, `project-docs/flows/`.

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.
