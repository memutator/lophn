# object-export-closure

내보내기가 같은 그래프를 반대로 읽게 한다: 내보낼 것이 기대는 것(agent 정의 → skill, 앱, MCP 설정)을 선언에서 계산해 실을 수 있는 것은 싣고 다른 길로 가는 것(앱은 release로 간다)과 받는 쪽에 없는 것은 보이며, `settings export`가 그것을 보이게 한다. 내보내는 것에서 환경에 기대는 곳(보낸 쪽 home 경로가 든 줄, 그 밖의 절대 경로, 보낸 쪽 OS)을 글자 검색으로 찾아 표시하고, 받는 쪽이 적용할 때 그 목록을 follow-up으로 그 workspace의 agent에게 넘긴다.

- 단위: object-export (wave 3)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/core/object-graph/closure.ts` (새 file)
  - `packages/core/folder/settings-export.ts`, `packages/core/folder/export-environment.ts` (새 file. 환경에 기대는 곳 찾기)
  - `packages/protocol/folder/settings-export.ts`
  - `packages/core/main/daemon/wiring/folder.ts` (settings export service의 조립과 받는 쪽 follow-up)
  - `packages/cli/commands/settings.ts`, `packages/shell/renderer/workspace/sidebar/export-workflow-dialog.tsx` (기대는 것과 환경 표시를 보이는 곳. 살 단계에서 좁힌다)
- 읽을 것:
  - architecture: `project-docs/architecture/folder-sync.md`, `multi-computer.md`, `agent-definition.md`(agent 정의가 가리키는 skill·앱·MCP), `settings.md`
  - 제품 결정: `project-docs/products/roadmap/object-graph.md` "내보내는 길은 의존을 거의 모른다" 표, 모양 3(같이 갈 것, 환경 차이는 agent가 맞춘다, lophn이 구조로 아는 자리는 뿌리 기준으로 적는다), 정한 것 2·7·9, "다른 roadmap과 맞닿는 곳"의 "계정은 컴퓨터마다 따로다"
  - boundary·module: `boundary-catalog.yaml`의 `folder`, `core`(follow-ups), `coding-agent-cli`, `module-catalog.yaml`의 `packages/core/folder`, `packages/core/follow-ups`
- 계약:
  - 쓰는 것: `object-graph-declare`의 꼴과 `packages/core/main/daemon/object-declarations.ts`의 목록(참조를 거꾸로 읽는다), `packages/core/follow-ups/mod.ts`의 `insertFollowUp`(origin `cascade`와 같은 길).
  - 내놓는 것: `settings_export.send`·`settings_export.apply` 결과에 실린 기대는 것과 환경 표시(protocol의 칸). 받는 쪽에 없는 것은 막지 않고 알리고 보낸다(정한 것 9). 자동으로 바꿔 쓰는 장치는 만들지 않는다(정한 것 7).
- 등록할 것(lead가 고친다): `project-docs/flows/`(route 결과와 CLI 출력이 바뀌면).

## 할 일

(살 단계에서 채운다)

## 끝남

(살 단계에서 채운다)

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.
