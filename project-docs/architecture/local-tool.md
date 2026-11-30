# local-tool

사람이나 lophn agent가 본체를 다시 build하지 않고 file 하나로 lophn agent에 native tool을 더하는 길이다. `tools/` 폴더의 TypeScript·JavaScript file 하나가 tool 하나이고, model에는 `local__<name>`으로 보인다. 사람이 그 file의 지금 내용을 한 번 승인하기 전에는 아무것도 돌지 않는다. lophn을 넓히는 다른 단위인 plugin([plugin.md](plugin.md))은 agent에게 tool을 주지 않으므로, agent에 tool을 더하는 길은 이것과 외부 MCP(`mcp__`)다.

## 문제

- 사용자나 lophn agent가 본체 재빌드 없이 바로 model의 `tools[]`에 native tool을 더할 file 기반 길이 필요했다. 옛 System Extension(manifest, CJS bundle, Settings › System › Extensions)은 쓰는 곳이 내장 둘(`harness`, `harness-gui`)뿐이었고 extension tool은 실제 사용자가 없어 걷어냈다.
- agent가 `file.write`로 쓸 수 있는 폴더의 script가 사람이 보지 않은 채 돌면, agent가 만든 code의 실수가 사람의 env와 file 권한으로 돈다.

## 목표와 비목표

- 목표: file 하나로 schema와 실행을 같이 둔다. build가 없다(Node가 TS·JS file을 바로 돌린다).
- 목표: 사람이 승인한 내용만 돈다. 내용이 바뀌면 다시 묻는다.
- 비목표: tool을 묶어 켜고 끄는 단위. lophn 화면을 넓히는 일은 plugin이 맡는다.

## 모델

로컬 tool은 Skill(`skills/`)과 같은 세 층의 `tools/` 폴더에서 발견한다(뒤 층이 같은 이름의 앞 층을 덮어쓴다).

1. **전역**: `<data root>/tools/`
2. **workspace 저장소**: `<workspace folder>/.lophn/tools/`(project 첫 폴더 또는 앱 source)
3. **workspace 데이터(그릇)**: `<data root>/{home,projects/<prj>,apps/<app>}/tools/`(세 workspace 종류 모두 `file.write`·`file.edit` 허용 범위와 rewind 대상에 든다. Home agent도 자기 `tools/`를 쓰고 rewind로 되돌린다)

- file 꼴: TypeScript·JavaScript 단일 file(`_`·`.`로 시작하는 file, test file, type 선언 file은 뺀다). file 이름(확장자 제외)이 tool 이름(`[a-z][a-z0-9_]*`, `__` 금지)이다.
- model에 보이는 이름: `local__<name>`(전체 64자 이하). 내장 tool과 `mcp__`와 겹치지 않는다.
- export 모양: `export default { description, inputSchema, effect?, execute(input, { cwd }) }`. `effect`가 없으면 `"external"`이다. `execute`는 문자열 또는 `{ type: "text", text } | { type: "image", mimeType, data }` 배열을 돌려준다.
- 노출: `lophn` runtime은 발견된 모든 로컬 tool을 `tools[]`에 싣고, `custom` runtime은 정의의 `tools` 칸에 고른 이름(`local__<name>`)만 싣는다. file이 바뀌면 다음 turn에 `tools_changed` notice로 알린다.
- **fail-closed 신뢰 검증 (`(realpath, sha256)`)**: 세 층의 로컬 tool은 모두 같은 신뢰 검증을 거친다.
  - 정본은 core 소유 data root 설정 `approvals.local_tool_trust`(`locked: true`, 사람만 고친다)의 `{ path: realpath, sha256, trusted_at }` 목록이다. 저장소 안에 신뢰 설정을 두지 않는다.
  - 발견할 때 file마다 `realpath`와 내용 `sha256`을 잰다. 신뢰 목록에 맞는 `(realpath, sha256)`이 없는 script는 **metadata 읽기(`inspect`)에서도 자식 process로 돌리지 않고** stub 정의와 `local_tool` gate로만 올린다.
  - 실행 직전 `tool_gate/check`의 `local_tool` 판정은 사람 전용 등급(`personOnly`)이다. 신뢰 목록에 없거나 신뢰한 뒤 내용이 바뀐(`changed`) script는 어느 권한 단계(`full` 포함)에서도 `once | reject`로 사람에게 직접 묻는다. unattended turn과 팀 자식에서는 `deny no_person`이다(부모가 대신 신뢰하지 못한다).
  - 사람이 승인 card에서 `once`를 누르면 그때의 `(realpath, sha256)`이 `approvals.local_tool_trust`에 남아 같은 내용의 다음 실행은 묻지 않는다. 내용이 바뀌어 `sha256`이 달라지면 다음 실행 때 다시 묻는다.
  - 사람은 `/permissions` 화면(desktop 사람 전용 `permissions/trust-local-tool`, `permissions/untrust-local-tool`)에서 신뢰를 보고 주고 거둔다. 원격 기기와 폰은 로컬 script 신뢰를 주거나 거두지 못한다.

## 지키는 것

1. **격리 실행**: 로컬 tool의 metadata 읽기(`inspect`)와 실행(`run`)은 core나 agent runtime process 안에서 직접 import하지 않고 따로 된 Node 자식 process로 돌린다.
2. **신뢰 전 무실행(fail-closed)**: `(realpath, sha256)`이 `approvals.local_tool_trust`에 맞지 않으면 `inspect`조차 돌리지 않고 stub 정의로만 내놓으며, 실행 전 `local_tool` gate에서 사람의 직접 승인(`once`, 사람 전용 등급)을 받아야 한다. script 내용이 바뀌면 옛 신뢰는 무효가 되어 다시 묻는다.
3. **내부 env 차단**: 자식 process에는 `LOPHN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`를 뺀 env만 넘긴다. agent 자격 token이나 내부 설정이 로컬 tool code로 새지 않는다.
4. **큰 결과 spill**: 글 결과가 24 KiB를 넘으면 내장·MCP tool과 같이 `<data root>/tool-results/`로 spill한다.
5. **호환성**: 옛 agent 정의 file에 남은 `extensions` 칸은 `agents.drop-extensions` data step이 기동 때 지운다.

## 경계와 계약

- tool 이름 공간 `local__<name>`, tool gate 판정 `local_tool`(사람 전용 등급, [approval.md](approval.md)).
- 설정 `approvals.local_tool_trust`(locked). plugin의 믿음 `plugins.trust`와 섞지 않는다.
- route `permissions/trust-local-tool`, `permissions/untrust-local-tool`(desktop 사람만).
- notice `tools_changed`.

## 결정

- **System Extension 제거와 `harness`·`harness-gui` 내장화** (사람, 2026-11-21): `harness`와 `harness-gui`는 늘 켜지는 기본 기능으로 합치고, 단축키 43개는 기본 단축키 표로 옮겼다.
- **TS/JS 단일 file export와 lophn agent `tools[]` 노출** (사람·agent, 2026-11-21): Node 24가 TS·JS file을 바로 돌리므로 build 없이 file 하나에 schema와 실행을 같이 둔다. 바깥 CLI(`lophn tool`)는 필요할 때 더한다.
- **로컬 tool `(realpath, sha256)` fail-closed 신뢰 검증** (사람, 2026-11-25): `<workspace>/.lophn/tools/*`뿐 아니라 agent가 `file.write`로 쓸 수 있는 `<data root>/tools/`와 workspace 데이터 `tools/`도 처음과 내용이 바뀌었을 때 사람에게 한 번 묻고 data root 설정(`approvals.local_tool_trust`)에 `(realpath, sha256)`을 남긴다. 신뢰 전에는 `inspect`도 돌리지 않는다. 사람 전용 등급으로 두어 unattended나 팀 부모가 임의 script를 대신 신뢰하지 못하게 한다.
- **이 문서를 plugin 문서에서 떼어 냈다** (agent, 2026-11-30): 옛 extension 문서가 로컬 tool과 걷어낸 System Extension을 같이 적었다. plugin이 그 이름의 자리를 맡으면서 로컬 tool은 agent에 tool을 주는 길이고 plugin은 tool을 주지 않으므로 개념을 나눴다. 믿음의 원칙(지금 내용의 hash를 사람이 승인하고 바뀌면 다시 묻는다)은 plugin이 그대로 쓴다.

## 열린 것

- 로컬 tool을 부르는 바깥 CLI(`lophn tool`)는 없다.
