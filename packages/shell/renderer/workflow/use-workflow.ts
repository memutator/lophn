// workflow 탭이 source에서 읽고 쓰는 곳. 정의는 열릴 때와 [Refresh]에서, instance 목록과 고른 instance는 처음과
// `workflow_instances` 변경이 올 때와 시작·멈춤이 끝난 뒤에 다시 읽는다. 읽는 동안 앞 값을 두고, 읽기 실패는 앞 값을 지우지 않고 알린다.

import { t } from "@lophn/i18n";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Id } from "../../../protocol/base/ids.ts";
import {
  agentHandleKey,
  HARNESS_RUNTIMES,
  type HarnessLaunch,
  isHarnessRuntime,
} from "../../../protocol/lophn-agent/agent-values.ts";
import {
  DEFAULT_PERMISSION_MODE,
  type PermissionMode,
} from "../../../protocol/lophn-agent/turn-values.ts";
import { CODING_BUILTINS } from "../../../protocol/lophn-agent/workspaces.ts";
import {
  workflowInstanceRead,
  workflowList,
  workflowSave,
} from "../../../protocol/workflows/routes.ts";
import { readRoute, useFollowedRead } from "../desktop/connection/core-read.ts";
import { useOptionalEventClient } from "../desktop/connection/events/hooks.tsx";
import type {
  CallableAgentOptionView,
  WorkflowInstanceSummaryView,
  WorkflowStartWorktreeView,
  WorkspaceSource,
} from "../workspace/source.ts";
import {
  instanceTitle,
  isWorkflowId,
  type RichWorkflowEntryView,
  type RichWorkflowInstanceDetailView,
} from "./model.ts";

function isBuiltinHarnessAgent(agent: string): boolean {
  const key = agentHandleKey(agent);
  if ((HARNESS_RUNTIMES as readonly string[]).includes(key)) return true;
  return CODING_BUILTINS.some(
    (b) => agentHandleKey(b.harness) === key || agentHandleKey(b.id) === key,
  );
}

export interface ParticipantModeSpec {
  readonly key: string;
  readonly label: string;
  readonly mode: PermissionMode;
}

export interface ParticipantHarnessSpec {
  readonly key: string;
  readonly choices: readonly HarnessLaunch[];
  readonly configured: string;
}

export interface WorkflowNotice {
  readonly title: string;
  readonly body: string;
}

export type Definitions =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  /** entry가 null이면 이 이름의 workflow가 목록에 없다(지워졌다). */
  | {
      readonly state: "ready";
      readonly entry: RichWorkflowEntryView | null;
      readonly callableAgents: readonly CallableAgentOptionView[];
    };

export type SaveWorkflowOutcome =
  | { readonly ok: true; readonly name: string; readonly entryId?: string }
  | { readonly ok: false; readonly code: string };

export interface UseWorkflow {
  readonly definitions: Definitions;
  readonly instances: readonly WorkflowInstanceSummaryView[] | null;
  readonly detail: RichWorkflowInstanceDetailView | null;
  readonly notice: WorkflowNotice | null;
  /** YAML workflow의 단계별 lophn agent 기본 권한 단계(step 이름 → 단계). harness·사람·program 단계는 제외한다. */
  readonly stepModes: Readonly<Record<string, PermissionMode>>;
  /** flow workflow의 lophn agent 참가자별 기본 권한 단계. harness·사람은 제외한다. */
  readonly participantModes: readonly ParticipantModeSpec[];
  readonly participantHarnesses: readonly ParticipantHarnessSpec[];
  closeNotice(): void;
  refresh(): void;
  /** 성공하면 true. 실패하면 알림을 띄우고 false다. */
  start(
    text: string,
    step?: string,
    inputs?: Record<string, unknown>,
    options?: {
      readonly title?: string;
      readonly open?: "tab" | "background";
      readonly stepOpen?: Record<string, "tab" | "background">;
      readonly stepModes?: Record<string, PermissionMode>;
      readonly participantModes?: Record<string, PermissionMode>;
      readonly participantHarnessChoices?: Record<string, string>;
      readonly worktree?: WorkflowStartWorktreeView;
    },
  ): Promise<boolean>;
  stop(): void;
  retry(step?: string): void;
  resume(useLatestCode?: boolean): void;
  rename(title: string): void;
  /** 일회성·override instance를 project의 정식 workflow 폴더로 저장(승격)한다. */
  saveWorkflow?: (
    name: string,
    overwrite?: boolean,
  ) => Promise<SaveWorkflowOutcome>;
  /** 시작 전(instance 생략) 또는 실행 중(instance 지정) 편집용 lophn 세션을 연다. 실패하면 알림을 띄운다. */
  openEditor(targetInstance?: string): void;
  /** 단계 하나의 기본 권한 단계를 `approvals.workflow_modes`에 저장한다(`workflow.yaml`은 건드리지 않는다). */
  saveStepModeDefault?: (
    step: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
  /** flow 참가자 하나의 기본 권한 단계를 `approvals.workflow_modes`에 저장한다(`workflow.yaml`은 건드리지 않는다). */
  saveParticipantModeDefault?: (
    key: string,
    mode: PermissionMode,
  ) => Promise<boolean>;
  saveDefaults?: (patch: {
    readonly default_step?: string | null;
    readonly open?: "tab" | "background" | null;
    readonly worktree?: "main" | "new" | null;
    readonly step_open?: Readonly<Record<string, "tab" | "background" | null>>;
    readonly inputs?: Readonly<Record<string, unknown>>;
  }) => Promise<boolean>;
}

export function useWorkflow({
  source,
  project,
  workflow,
  instance,
  onInstance,
  onStarted,
  onOpenEditor,
}: {
  source: WorkspaceSource;
  /** prj id. */
  project: string;
  /** 정의 id(definition 탭). 일회성이나 지운 workflow의 instance 탭은 기록된 이름이다. */
  workflow: string;
  instance: string | null;
  onInstance: (instance: string | null, definition?: string) => void;
  onStarted?: (started: {
    readonly instance: string;
    readonly title: string | null;
  }) => void;
  onOpenEditor?:
    | ((opened: {
        readonly session: string;
        readonly agent: string;
        readonly instance?: string;
      }) => void)
    | null;
}): UseWorkflow {
  const eventClient = useOptionalEventClient();
  const [definitions, setDefinitions] = useState<Definitions>({
    state: "loading",
  });
  const [notice, setNotice] = useState<WorkflowNotice | null>(null);
  const [definitionReads, setDefinitionReads] = useState(0);
  const [stepModes, setStepModes] = useState<
    Readonly<Record<string, PermissionMode>>
  >({});
  const [participantHarnesses, setParticipantHarnesses] = useState<
    readonly ParticipantHarnessSpec[]
  >([]);
  const [participantModes, setParticipantModes] = useState<
    readonly ParticipantModeSpec[]
  >([]);
  const haveDefinitions = useRef(false);

  // 알림은 effect에서 뜨므로 그때의 정의 이름을 쓴다. 탭이 가진 값은 id일 수 있다.
  const labelRef = useRef(workflow);
  const unreadable = useCallback(
    (body: string) =>
      setNotice({
        title: t("workflow.title.read-failed", {
          workflow: labelRef.current,
        }),
        body,
      }),
    [],
  );

  useEffect(() => {
    let live = true;
    void Promise.all([
      source.workflows(project),
      eventClient === null
        ? Promise.resolve({ ok: false as const })
        : readRoute(eventClient.core, workflowList, { project }).catch(() => ({
            ok: false as const,
          })),
    ]).then(([result, rawList]) => {
      if (!live) return;
      if (result.ok) {
        haveDefinitions.current = true;
        const baseEntry =
          result.value.find((item) =>
            isWorkflowId(workflow)
              ? item.id === workflow
              : item.name === workflow,
          ) ?? null;
        const rawEntry =
          baseEntry === null || !rawList.ok
            ? undefined
            : rawList.value.workflows.find((item) =>
                baseEntry.id !== null
                  ? item.id === baseEntry.id
                  : item.name === baseEntry.name,
              );
        const merged: RichWorkflowEntryView | null =
          baseEntry === null
            ? null
            : rawEntry === undefined
              ? (baseEntry as RichWorkflowEntryView)
              : {
                  ...baseEntry,
                  ...(rawEntry.folder !== undefined
                    ? { folder: rawEntry.folder }
                    : {}),
                  ...(rawEntry.has_doc !== undefined
                    ? { has_doc: rawEntry.has_doc }
                    : {}),
                  ...(rawEntry.doc !== undefined ? { doc: rawEntry.doc } : {}),
                  ...(rawEntry.flow_code !== undefined
                    ? { flow_code: rawEntry.flow_code }
                    : {}),
                  ...(rawEntry.flow_sdk !== undefined
                    ? { flow_sdk: rawEntry.flow_sdk }
                    : {}),
                  ...(rawEntry.flow_sdk_status !== undefined
                    ? { flow_sdk_status: rawEntry.flow_sdk_status }
                    : {}),
                  participants: rawEntry.participants ?? baseEntry.participants,
                  steps: rawEntry.steps ?? baseEntry.steps,
                };
        setDefinitions({
          state: "ready",
          entry: merged,
          callableAgents: result.callableAgents ?? [],
        });
      } else if (haveDefinitions.current) {
        unreadable(t("workflow.error.load-failed"));
      } else {
        setDefinitions({ state: "failed" });
      }
    });
    return () => {
      live = false;
    };
  }, [source, eventClient, project, workflow, definitionReads, unreadable]);

  // instance 이름은 project·workflow를 싣지 않아 어느 instance가 바뀌어도 목록을 다시 읽는다.
  const instancesRead = useFollowedRead(
    // 이름뿐인 workflow(일회성, 지운 workflow의 instance 탭)는 정의가 없어 읽을 목록이 없다.
    () =>
      isWorkflowId(workflow)
        ? source.workflowInstances({ project, workflow_id: workflow })
        : Promise.resolve({ ok: true as const, value: [] }),
    ["workflow_instances"],
    `${project}\0${workflow}`,
  );
  const detailRead = useFollowedRead(
    async (core) => {
      if (instance === null) {
        return { ok: true as const, value: null };
      }
      const res = await source.workflowInstance(instance);
      if (!res.ok) return res;
      const base = res.value as RichWorkflowInstanceDetailView;
      let codeChanged = base.code_changed;
      if (
        codeChanged === undefined &&
        base.instance.one_off !== true &&
        typeof base.instance.code_snapshot === "string" &&
        base.instance.code_snapshot.length > 0
      ) {
        const raw = await readRoute(core, workflowInstanceRead, {
          instance: instance as Id<"wfi">,
        }).catch(() => ({ ok: false as const }));
        if (raw.ok && raw.value.code_changed !== undefined) {
          codeChanged = raw.value.code_changed;
        }
      }
      let parentTitle = base.parent_title;
      if (
        parentTitle === undefined &&
        base.instance.started_by.kind === "workflow"
      ) {
        const parentRes = await source
          .workflowInstance(base.instance.started_by.instance)
          .catch(() => ({ ok: false as const }));
        if (parentRes.ok) {
          const computed = instanceTitle(parentRes.value.instance);
          if (computed !== "") parentTitle = computed;
        }
      }
      if (
        codeChanged === base.code_changed &&
        parentTitle === base.parent_title
      ) {
        return { ok: true as const, value: base };
      }
      return {
        ok: true as const,
        value: {
          ...base,
          ...(codeChanged === undefined ? {} : { code_changed: codeChanged }),
          ...(parentTitle === undefined ? {} : { parent_title: parentTitle }),
        },
      };
    },
    [{ name: "workflow_instances", id: instance }],
    instance ?? "",
  );
  const failed =
    instancesRead.loaded.state === "failed" ||
    detailRead.loaded.state === "failed";
  useEffect(() => {
    if (failed) unreadable(t("workflow.error.instances-failed"));
  }, [failed, unreadable]);
  const instances =
    instancesRead.loaded.state === "ready" ? instancesRead.loaded.value : null;
  const detail =
    detailRead.loaded.state === "ready" ? detailRead.loaded.value : null;
  const reload = () => {
    instancesRead.reload();
    detailRead.reload();
  };

  const entry = definitions.state === "ready" ? definitions.entry : null;
  // 알림에 보이는 이름이다: 정의의 지금 이름, 없으면 탭이 가진 값.
  const label = entry?.name ?? workflow;
  labelRef.current = label;
  const callableAgents =
    definitions.state === "ready" ? definitions.callableAgents : [];

  // lophn agent 참가자만 뽑아 기억된 workflow 설정 → agent 기본 → 전역 기본 순으로 권한 단계를 채운다.
  // YAML workflow는 단계별(`stepModes`), flow workflow는 참가자별(`participantModes`)로 제공한다.
  useEffect(() => {
    if (entry === null || entry.participants === null) {
      setStepModes({});
      setParticipantModes([]);
      setParticipantHarnesses([]);
      return;
    }
    const participants = entry.participants;
    let live = true;
    void (async () => {
      const [rememberedRead, defaultRead, agentsRead] = await Promise.all([
        (entry.id === null
          ? undefined
          : source.readWorkflowModes?.(entry.id)) ??
          Promise.resolve({ ok: true as const, value: {} }),
        source.readDefaultMode?.() ??
          Promise.resolve({
            ok: true as const,
            value: DEFAULT_PERMISSION_MODE,
          }),
        source.agentsSource?.list(entry.project) ??
          Promise.resolve({ ok: true as const, value: [] }),
      ]);
      if (!live) return;
      const remembered: Readonly<Record<string, PermissionMode>> =
        rememberedRead.ok ? rememberedRead.value : {};
      const globalDefault = defaultRead.ok
        ? defaultRead.value
        : DEFAULT_PERMISSION_MODE;
      const agentRows = agentsRead.ok ? agentsRead.value : [];
      setParticipantHarnesses(
        Object.entries(participants).flatMap(([key, participant]) => {
          if ("kind" in participant || participant.on !== undefined) return [];
          const row = agentRows.find(
            (item) =>
              item.assignment === participant.agent ||
              agentHandleKey(item.handle) === agentHandleKey(participant.agent),
          );
          if (
            row?.harness_launches === undefined ||
            row.harness_launches.length < 2
          )
            return [];
          return [
            {
              key,
              choices: row.harness_launches,
              configured:
                participant.harness_choice ??
                row.default_harness_choice ??
                row.harness_launches[0]!.key,
            },
          ];
        }),
      );
      const agentModeById = new Map<string, PermissionMode>();
      const lophnEntries = Object.entries(participants).filter(
        ([, participant]) => {
          if ("kind" in participant) return false;
          if (isBuiltinHarnessAgent(participant.agent)) return false;
          const row = agentRows.find(
            (item) =>
              item.handle === participant.agent ||
              item.name === participant.agent ||
              item.assignment === participant.agent,
          );
          if (row?.runtime !== undefined && isHarnessRuntime(row.runtime)) {
            return false;
          }
          const callable = callableAgents.find(
            (item) =>
              item.name === participant.agent ||
              item.label === participant.agent,
          );
          if (callable?.kind === "coding") {
            return false;
          }
          return true;
        },
      );
      if (source.agentsSource !== undefined) {
        await Promise.all(
          lophnEntries.map(async ([, participant]) => {
            if ("kind" in participant) return;
            const row = agentRows.find(
              (item) =>
                item.handle === participant.agent ||
                item.name === participant.agent ||
                item.assignment === participant.agent,
            );
            if (row === undefined) return;
            if (row.glance?.permissionMode !== undefined) {
              agentModeById.set(row.assignment, row.glance.permissionMode);
              return;
            }
            const detail = await source.agentsSource?.readAgent(
              entry.project,
              row.assignment,
            );
            if (
              detail !== undefined &&
              detail.ok &&
              detail.value.definition.permission_mode !== undefined
            ) {
              agentModeById.set(
                row.assignment,
                detail.value.definition.permission_mode,
              );
            }
          }),
        );
      }
      if (!live) return;
      const baseModeByParticipant = new Map<string, PermissionMode>();
      const resolvedParticipants: ParticipantModeSpec[] = lophnEntries.map(
        ([key, participant]) => {
          const agentRef = "agent" in participant ? participant.agent : key;
          const row = agentRows.find(
            (item) =>
              item.handle === agentRef ||
              item.name === agentRef ||
              item.assignment === agentRef,
          );
          const agentMode =
            row === undefined ? undefined : agentModeById.get(row.assignment);
          const mode = remembered[key] ?? agentMode ?? globalDefault;
          baseModeByParticipant.set(key, mode);
          return {
            key,
            label: row?.name ?? agentRef,
            mode,
          };
        },
      );
      if (entry.kind === "flow") {
        setStepModes({});
        setParticipantModes(resolvedParticipants);
        return;
      }
      const nextStepModes: Record<string, PermissionMode> = {};
      for (const step of entry.steps ?? []) {
        const by = participants[step.by];
        const effectiveKey =
          by !== undefined && "kind" in by && by.kind === "human"
            ? step.with
            : step.by;
        if (effectiveKey === null) continue;
        const base = baseModeByParticipant.get(effectiveKey);
        if (base === undefined) continue;
        nextStepModes[step.name] = remembered[`step:${step.name}`] ?? base;
      }
      setStepModes(nextStepModes);
      setParticipantModes(resolvedParticipants);
    })();
    return () => {
      live = false;
    };
  }, [source, entry, callableAgents, definitionReads]);

  return {
    definitions,
    instances,
    // 고른 instance를 바꾼 직후 앞 instance의 값이 남아 보이지 않게 한다.
    detail:
      instance !== null && detail?.instance.id === instance ? detail : null,
    notice,
    stepModes,
    participantModes,
    participantHarnesses,
    closeNotice: () => setNotice(null),
    refresh() {
      setDefinitionReads((count) => count + 1);
      reload();
    },
    async start(text, step, inputs, options) {
      if (entry === null) return false;
      const result = await source.startWorkflow({
        workflow: entry.key,
        ...(options?.title === undefined ? {} : { title: options.title }),
        text,
        step,
        ...(inputs === undefined ? {} : { inputs }),
        ...(options?.open === undefined ? {} : { open: options.open }),
        ...(options?.stepOpen === undefined
          ? {}
          : { step_open: options.stepOpen }),
        ...(options?.stepModes === undefined
          ? {}
          : { step_modes: options.stepModes }),
        ...(options?.participantModes === undefined
          ? {}
          : { participant_modes: options.participantModes }),
        ...(options?.participantHarnessChoices === undefined
          ? {}
          : { participant_harness_choices: options.participantHarnessChoices }),
        ...(options?.worktree === undefined
          ? {}
          : { worktree: options.worktree }),
      });
      if (!result.ok) {
        setNotice({
          title: t("workflow.title.start-failed", { workflow: label }),
          body:
            result.message === "invalid_input"
              ? t("workflow.error.start-invalid-inputs")
              : t("workflow.error.start-failed"),
        });
        return false;
      }
      setNotice(null);
      instancesRead.reload();
      if (onStarted !== undefined) {
        onStarted({
          instance: result.value.instance,
          title: result.value.title ?? null,
        });
      } else {
        onInstance(result.value.instance);
      }
      return true;
    },
    stop() {
      if (instance === null) return;
      void source.stopWorkflow(instance).then((result) => {
        if (!result.ok) {
          setNotice({
            title: t("workflow.title.stop-failed", { workflow: label }),
            body: t("workflow.error.stop-failed"),
          });
        }
        reload();
      });
    },
    retry(step) {
      if (instance === null) return;
      void source.retryWorkflowTask(instance, step).then((result) => {
        if (!result.ok) {
          setNotice({
            title: t("workflow.title.retry-failed", { workflow: label }),
            body: t("workflow.error.retry-failed"),
          });
        }
        reload();
      });
    },
    resume(useLatestCode = false) {
      if (instance === null) return;
      void source.resumeWorkflow(instance, { useLatestCode }).then((result) => {
        if (!result.ok) {
          setNotice({
            title: t("workflow.title.resume-failed", { workflow: label }),
            body: t("workflow.error.resume-failed"),
          });
        }
        reload();
      });
    },
    rename(title) {
      if (instance === null || source.renameWorkflowInstance === undefined) {
        return;
      }
      const trimmed = title.trim();
      if (trimmed === "") return;
      void source.renameWorkflowInstance(instance, trimmed).then((result) => {
        if (result.ok) reload();
      });
    },
    ...(eventClient !== null ||
    "saveWorkflow" in (source as unknown as Record<string, unknown>)
      ? {
          async saveWorkflow(
            name: string,
            overwrite = false,
          ): Promise<SaveWorkflowOutcome> {
            if (instance === null) {
              return { ok: false, code: "invalid_input" };
            }
            const customSave = (
              source as {
                saveWorkflow?: (input: {
                  instance: string;
                  name: string;
                  overwrite?: boolean;
                }) => Promise<{ ok: true } | { ok: false; message: string }>;
              }
            ).saveWorkflow;
            if (customSave !== undefined) {
              const saved = await customSave({ instance, name, overwrite });
              if (!saved.ok) return { ok: false, code: saved.message };
              setNotice(null);
              setDefinitionReads((count) => count + 1);
              reload();
              return { ok: true, name };
            }
            if (eventClient === null) {
              return { ok: false, code: "unavailable" };
            }
            const reply = await eventClient.core.call({
              kind: workflowSave.kind,
              resource: workflowSave.resource,
              method: workflowSave.method,
              body: {
                instance,
                name,
                ...(overwrite ? { overwrite: true } : {}),
              },
            });
            if (!reply.ok) {
              return { ok: false, code: reply.error?.code ?? "internal" };
            }
            setNotice(null);
            let entryId: string | undefined;
            const refreshed = await source.workflows(project);
            if (refreshed.ok) {
              entryId =
                refreshed.value.find((w) => w.name === name)?.id ?? undefined;
            }
            setDefinitionReads((count) => count + 1);
            reload();
            return {
              ok: true,
              name,
              ...(entryId === undefined ? {} : { entryId }),
            };
          },
        }
      : {}),
    openEditor(targetInstance) {
      const openWorkflowEditor = source.openWorkflowEditor;
      if (openWorkflowEditor === undefined || onOpenEditor == null) return;
      // 라우트는 폴더 이름을 받는다. 정의 탭의 값은 정의 id라 목록을 읽기 전에는 이름을 모른다(id를 이름으로 넘기지 않는다).
      const folderName =
        entry?.name ?? (workflow.startsWith("wfl_") ? null : workflow);
      if (folderName === null) {
        setNotice({
          title: t("workflow.title.open-editor-failed", { workflow: label }),
          body: t("workflow.error.open-editor-failed"),
        });
        return;
      }
      void openWorkflowEditor({
        project,
        workflow: folderName,
        ...(targetInstance === undefined ? {} : { instance: targetInstance }),
      }).then((result) => {
        if (!result.ok) {
          setNotice({
            title: t("workflow.title.open-editor-failed", { workflow: label }),
            body: t("workflow.error.open-editor-failed"),
          });
          return;
        }
        setNotice(null);
        onOpenEditor({
          session: result.value.session,
          agent: result.value.agent,
          ...(targetInstance === undefined ? {} : { instance: targetInstance }),
        });
      });
    },
    ...(source.saveWorkflowModes === undefined
      ? {}
      : {
          async saveStepModeDefault(step, mode) {
            if (
              entry === null ||
              entry.id === null ||
              source.saveWorkflowModes === undefined
            ) {
              return false;
            }
            const saved = await source.saveWorkflowModes(entry.id, {
              [`step:${step}`]: mode,
            });
            if (!saved.ok) {
              setNotice({
                title: t("workflow.title.save-default-failed", {
                  workflow: label,
                }),
                body: t("workflow.error.remember-modes-failed"),
              });
              return false;
            }
            setNotice(null);
            setStepModes((prev) => ({ ...prev, [step]: mode }));
            return true;
          },
          async saveParticipantModeDefault(key, mode) {
            if (
              entry === null ||
              entry.id === null ||
              source.saveWorkflowModes === undefined
            ) {
              return false;
            }
            const saved = await source.saveWorkflowModes(entry.id, {
              [key]: mode,
            });
            if (!saved.ok) {
              setNotice({
                title: t("workflow.title.save-default-failed", {
                  workflow: label,
                }),
                body: t("workflow.error.remember-modes-failed"),
              });
              return false;
            }
            setNotice(null);
            setParticipantModes((prev) =>
              prev.map((item) => (item.key === key ? { ...item, mode } : item)),
            );
            return true;
          },
        }),
    ...(source.setWorkflowDefaults === undefined
      ? {}
      : {
          async saveDefaults(patch) {
            if (entry === null || source.setWorkflowDefaults === undefined) {
              return false;
            }
            const result = await source.setWorkflowDefaults({
              project: entry.project,
              workflow: entry.name,
              ...patch,
            });
            if (!result.ok) {
              setNotice({
                title: t("workflow.title.save-default-failed", {
                  workflow: label,
                }),
                body: t("workflow.error.save-default-failed"),
              });
              return false;
            }
            setNotice(null);
            setDefinitions((prev) =>
              prev.state === "ready"
                ? { ...prev, entry: result.value.entry }
                : prev,
            );
            return true;
          },
        }),
  };
}
