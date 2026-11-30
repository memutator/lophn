# at-mention

- 목표: 입력칸에서 `@`나 `+`로 붙일 것을 골라 글 속 칩으로 넣는다. file과 폴더, 그 CLI의 항목, 기계가 가진 plugin의 첨부 source까지 연다.
- 재료: `project-docs/products/roadmap/at-mention.md`(정한 것 1~14, 모양 1~5, "지금 코드", "먼저 확인할 것"), `project-docs/architecture/{agent-chat,harness-gui,acp,plugin,ui-surface}.md`, 이슈 `gui-composer-lacks-at-mention`.
- 범위 밖: 앱이 가진 source(roadmap 단계 4. 계획 `app-declaration`이 앱의 plugin 칸을 이은 뒤), lophn의 다른 것(session, artifact 등)을 source로, lophn agent의 MCP resource, 폰 입력칸의 `@`, 줄 범위, 인자를 받는 source.
- 단위: `mention`.

## 정한 것

roadmap의 "정한 것"을 따른다. 이 계획에서 더 정한 것:

- 계약은 한 번에 고정한다: `text.mentions`, 후보를 묻는 읽기와 capability, CLI 항목을 묻는 harness 메시지, plugin의 첨부 source 기여와 backend의 찾기·풀기 메시지를 wave 1의 한 task가 낸다. `text.mentions`가 ACP 메시지 schema에 들어 plugin 계약의 hash가 바뀌므로 계약 판을 한 번만 올린다.
- 붙인 file도 글 속 칩이 된다(`+`, 끌어다 놓기). 그림은 지금처럼 글 위 줄에 선다(글 속에 설 이름이 없다).
- 한글 IME 확인은 계획 밖 spike로 먼저 한다(planner가 띄운다). 막히면 입력칸 task를 다시 쓴다.
- adapter가 file 언급을 CLI의 `@` 꼴로 보내는 것은 녹화로 확인한 CLI만 한다. 확인 전의 CLI는 지금 보내는 꼴(경로 글)을 두고 범위만 칩으로 그린다.

## 순서

(brief 뼈대를 쓰며 채운다)

## 다른 계획과

- 계획 `app-declaration`과 같은 file을 고친다: 대화의 메시지 줄(`message-list/`, `thread-layout.ts`, `agent-tab-source.ts`), harness adapter(`core/harness-gui/`), `acp-build.ts`, `packages/sdk/agent/acp-types.ts`, plugin 계약(`packages/protocol/plugins/`), 폰 대화(`mobile/src/screens/session/thread.tsx`). 고치는 줄은 다르다. `status.py ready`가 도는 task와 겹치면 내지 않으니, 둘을 같이 돌리면 서로 기다리는 때가 있다.
- plugin 계약 판과 `@lophn/agent` 판을 두 계획이 다 올린다. 먼저 main에 올라간 쪽 다음 판을 쓴다(이 계획은 칸 더하기라 minor, `app-declaration`은 칸 빼기라 major).

## 사람이 정할 것

없다.

## 사람이 할 것

- spike branch를 `npm run dev`로 띄워 한글로 쳐 본다(조합 중 `@`, 칩 바로 뒤에서 조합, 조합 중 Enter).
- Claude와 omp의 `@"경로"` 녹화를 돌린다(실제 provider 호출). 돌리기 전에는 그 두 adapter가 지금 꼴로 남는다.

## lead가 할 일

- merge 때마다 `project-docs/flows/`(route, IPC, 내장 skill), 등록 file.
- 끝났을 때: `architecture/agent-chat.md`(입력칸, 언급), `acp.md`(`text.mentions`), `harness-gui.md`(adapter가 언급을 보내고 되찾는 길), `plugin.md`(첨부 source, "열린 것"에서 빼기). `sdk-note`(SDK 판, plugin 계약 판, `write-plugin` skill). change-log 항목. 이슈 `gui-composer-lacks-at-mention`을 닫는다.
