# @lophn/declaration 7.2.1

Previous: 7.2.0
Breaking: no. Move together with `@lophn/app-ui` 3.3.1 or `@lophn/app-ui-native` 2.0.5 if used.

Updated the guide to reflect that call policy and private workspace restrictions were removed: apps receive `lophn` events from every workspace and Home (`call.settled` and `data.changed` remain scoped to that app).

```json
// package.json, before
"@lophn/declaration": "file:.lophn/sdk/declaration/7.2.0"
// after
"@lophn/declaration": "file:.lophn/sdk/declaration/7.2.1"
```

Update the same version in `lophn.ts` (`sdk_dependencies`). Nothing is required of an existing app; existing supported SDK versions remain supported.

## Instruction diff

Remove any assumption in the app's `AGENTS.md` or design notes that `lophn` events are filtered by call policy or blocked for private workspaces. Apps can subscribe to `lophn` events across every workspace and Home.

```diff
--- a/packages/sdk/declaration/guide.md
+++ b/packages/sdk/declaration/guide.md
@@ -203,4 +203,3 @@ import { defineApp, validateDeclaration } from "@lophn/declaration";
 - **보이는 범위.** event마다 일어난 workspace가 있고(payload의 `workspace`, `null`은 Home이다. 기계 전체의 일도 Home이다. `worktree.changed`는 `projectId`의 project다),
-  앱은 그 앱 workspace에 사는 agent가 call 정책으로 닿을 수 있는 workspace의 일만 받는다(같은 workspace는 늘 닿는다). private workspace의 앱은 Home의 일(창, 연결, 계정, lophn의 판)도 받지 못한다.
-  `call.settled`와 `data.changed`는 그 앱 하나에만 간다.
+  앱은 모든 workspace와 Home의 일을 받는다. `call.settled`와 `data.changed`는 그 앱 하나에만 간다.
 - **payload는 id와 종류, 작은 수뿐이다.** 제목, 메시지 글, tool 입력, 명령 줄, 터미널 출력, file 이름은 싣지 않는다. 필요하면 받은 id로 허락된 read(`sessions.list`, `worktrees()`, `lophn app`·`lophn job`·`lophn workflow`의 읽기 명령)를 한다.
```
