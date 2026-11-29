# @lophn/agent 1.25.0

Previous: 1.24.0
Breaking: no

No API change. lophn now keeps your memory as notes (entries) instead of a file; `agent.memory` adds, updates or removes one note by its id.

Nothing is required of an existing app's code. Nothing in your app reads or writes the memory file.

## Instruction diff

Your memory is no longer a file named `memory.md`. From now on do not open it as a file or call it `memory.md`; when you clean up an old workaround, add, update or remove the note with `agent.memory`. Nothing in your app's own `AGENTS.md` needs to change.

```diff
-   Clean up obsolete workarounds by ownership: edit `memory.md` (`agent.memory`)
+   Clean up obsolete workarounds by ownership: edit your memory (`agent.memory`)
-When cleaning up stale workarounds from earlier SDK versions: edit `memory.md`
+When cleaning up stale workarounds from earlier SDK versions: edit your memory
-  영향 그릇의 follow-up과 handoff를 자동 연결한다). 옛 우회 메모 정리 시 `memory.md`와 생성 skill은
+  영향 그릇의 follow-up과 handoff를 자동 연결한다). 옛 우회 메모 정리 시 자기 memory(`agent.memory`)와 생성 skill은
```
