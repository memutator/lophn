# @lophn/declaration 8.0.0

Previous: 7.2.1
Breaking: yes. The lophn events `workflow.*` no longer exist; a subscription that names one never fires and a declaration that lists one is refused. Move together with `@lophn/app-ui` 3.3.2 and `@lophn/app-ui-native` 2.0.6 if pinned.

lophn no longer runs workflow steps: a workflow is a playbook that one coordinator agent follows in an ordinary session. So the events `workflow.started`, `workflow.step_handed`, `workflow.escalated`, `workflow.human_answered`, `workflow.reported` and `workflow.ended` are removed, and `job.run_started` loses `instance` and the action `"workflow_start"`.

Find these names in `subscriptions` in `lophn.ts` and in the `subscribe("lophn", ...)` handlers, and remove them. If you leave one in `subscriptions`, preparing a release is refused with `subscription lophn/<name> is not an event lophn publishes`. To follow work an agent does, subscribe to `turn.ended` or the job events instead.

Before:

```ts
subscriptions: [
  { source: "lophn", event: "workflow.ended" },
  { source: "lophn", event: "job.run_started" },
],
// handler
subscribe("lophn", "job.run_started", async (payload) => {
  if (payload.instance !== null) track(payload.instance);
});
```

After:

```ts
subscriptions: [{ source: "lophn", event: "job.run_started" }],
// handler
subscribe("lophn", "job.run_started", async (payload) => {
  if (payload.session !== null) track(payload.session);
});
```

An app that never used these events only needs the new version in `lophn.ts` (`sdk_dependencies`) and `package.json`.

## Instruction diff

Drop the workflow events from the list of lophn events you rely on.

```diff
-- `job.run_started` — `{job, job_run, action: "agent_run"|"tool_run"|"workflow_start", session | null, instance | null}`.
+- `job.run_started` — `{job, job_run, action: "agent_run"|"tool_run", session | null}`.
-- workflow event는 모두 `{instance, workflow, project, started_by: "user"|"job"|"workflow"|"agent"}`를 싣고 `workspace`는 그 project다.
-  - `workflow.started`, `workflow.escalated`(`+ step | null`), `workflow.human_answered`(`+ step | null`), `workflow.reported`(`+ step`).
-  - `workflow.step_handed` — `+ {step, to: "agent"|"human", session | null}`. step을 agent나 사람에게 넘김.
-  - `workflow.ended` — `+ {outcome: "completed"|"stopped"}`.
```
