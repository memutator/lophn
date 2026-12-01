# @lophn/agent 2.2.0

Previous: 2.1.0
Breaking: no

Nothing in the agent SDK API changed. What changed is how you write your memory: the `agent.memory` tool is gone. A lophn agent now uses the same command as a coding agent, `lophn agent memory` (`add`, `update`, `remove`, or no word to list the notes), through the `lophn` tool, and asks the person with `lophn ask question` instead of the `ask` tool. Nothing is required of an existing app.

## Instruction diff

Where your app's `AGENTS.md` or your own notes say to write memory with `agent.memory` or to ask with the `ask` tool, use `lophn agent memory add|update|remove` and `lophn ask question` from now on.

```diff
# agent guide
@@ -77,3 +77,3 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
   매 turn마다 실려 느리고 비싸다.
-- 앱을 짓고 옮기는 lophn은 사람이 그 앱에서 고른 세부(임계값, 단축키)를 자기 memory(`agent.memory`)에
+- 앱을 짓고 옮기는 lophn은 사람이 그 앱에서 고른 세부(임계값, 단축키)를 자기 memory(`lophn agent memory`)에
   적고, 사람에게 다시 묻기 전에 memory부터 본다. 모든 workspace가 읽는 global memory(Home이 씀)도
@@ -84,3 +84,3 @@ import { contextBlock, useAgentSession } from "@lophn/agent";
   실수 삭제만 먼저 확인하고, 의도한 변경이면 사전 합의 대기 없이 바로 activate한다(activate 직후 core가
-  영향 그릇의 follow-up과 handoff를 자동 연결한다). 옛 우회 메모 정리 시 자기 memory(`agent.memory`)와 생성 skill은
+  영향 그릇의 follow-up과 handoff를 자동 연결한다). 옛 우회 메모 정리 시 자기 memory(`lophn agent memory`)와 생성 skill은
   직접 고치고 보고하며, 사람 소유의 `LOPHN.md`는 제안만 한다.
```
