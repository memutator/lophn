// 화면이 고정해 보이는 agent(머리·composer의 얼굴, 자리 이름)와 그 agent의 session 목록, session 관리
// (열기, archive, 지우기)와 권한 보기. 모두 snapshot read와 command이고 polling은 없다.

import { assignmentGet } from "../../../protocol/approvals/assignment.ts";
import {
  DEFAULT_PERMISSION_RULES_SETTING,
  PERMISSION_RULES_SETTING_KEY,
  type PermissionRuleCategory,
  permissionRulesSettingSchema,
} from "../../../protocol/approvals/permission-rules.ts";
import {
  localToolTrust,
  localToolUntrust,
  sessionGrantRevoke,
  sessionPermissionsRead,
} from "../../../protocol/approvals/permissions-view.ts";
import { appGet } from "../../../protocol/apps/apps.ts";
import { settingsList, settingsUpdate } from "../../../protocol/config/file.ts";
import { sessionSnapshotsList } from "../../../protocol/events/snapshot.ts";
import { agentRead } from "../../../protocol/lophn-agent/agent-definitions.ts";
import {
  changeSessionCredential,
  type WorkspaceSession,
  workspaceSessionList,
  workspaceSessionOpen,
  workspaceSessionRead,
} from "../../../protocol/lophn-agent/agent-sessions.ts";
import { providerRead } from "../../../protocol/lophn-agent/providers.ts";
import {
  archiveSession,
  deleteSession,
} from "../../../protocol/lophn-agent/sessions.ts";
import type {
  AgentId,
  Workspace,
} from "../../../protocol/lophn-agent/workspaces.ts";
import { projectApi } from "../../../protocol/projects/project-api.ts";
import { newId } from "../prefixed-id.ts";
import { codingFaceOf } from "../workspace/agents/coding-face.ts";
import {
  dropValue,
  type Env,
  type Memo,
  memo,
} from "./agent-tab-core-source-env.ts";
import type {
  AgentFace,
  PermissionsView,
  ProviderAccountView,
  SessionAccounts,
  SessionEntry,
  SessionStatus,
  SourceResult,
} from "./agent-tab-source.ts";

/** 얼굴(이름·자리 이름)을 기억하는 시간. */
const FACE_TTL_MS = 10_000;

// ---------------------------------------------------------------- 얼굴

type FaceDetails = AgentFace;

async function workspaceNameOf(
  env: Env,
  workspace: Workspace | null,
): Promise<SourceResult<string>> {
  if (workspace === null) return { ok: true, value: "" };
  if (workspace.kind === "project") {
    const read = await env.read(projectApi.get, { project: workspace.id });
    return read.ok ? { ok: true, value: read.value.project.title } : read;
  }
  const read = await env.read(appGet, { app: workspace.id });
  return read.ok ? { ok: true, value: read.value.app.name } : read;
}

const agentNames = new WeakMap<Env, Map<string, Promise<string | null>>>();

/** agent 이름. id마다 한 번 읽는다(lophn도 workspace마다 이름이 달라 그 id로 읽는다). 못 읽으면 null이다. */
export function agentNameOf(env: Env, agent: AgentId): Promise<string | null> {
  let known = agentNames.get(env);
  if (known === undefined) {
    known = new Map();
    agentNames.set(env, known);
  }
  let found = known.get(agent);
  if (found === undefined) {
    found = env
      .read(agentRead, { agent })
      .then((read) => (read.ok ? read.value.effective.name.value : null));
    known.set(agent, found);
  }
  return found;
}

// ---------------------------------------------------------------- 권한

/** 할당한 다른 컴퓨터의 앱마다 이름과 뺀 tool, 부를 때마다 물을 tool. */
async function readApps(
  env: Env,
): Promise<SourceResult<PermissionsView["apps"]>> {
  const read = await env.read(assignmentGet, { agent: env.agent });
  if (!read.ok) return read;
  const apps = [];
  for (const entry of read.value.assignment.entries) {
    apps.push({
      name: entry.name,
      removed: entry.removed_tools,
      ...(entry.ask_tools === undefined || entry.ask_tools.length === 0
        ? {}
        : { ask: entry.ask_tools }),
    });
  }
  return { ok: true, value: apps };
}

/** `/permissions` 보기. session이 있으면 `permissions/read`까지 함께 읽는다. */
export async function readPermissions(
  env: Env,
  session: string | null,
): Promise<SourceResult<PermissionsView>> {
  const [apps, sessionPerm] = await Promise.all([
    readApps(env),
    session === null
      ? Promise.resolve(null)
      : env.read(sessionPermissionsRead, { session }),
  ]);
  if (!apps.ok) return apps;
  return {
    ok: true,
    value: {
      apps: apps.value,
      ...(sessionPerm !== null && sessionPerm.ok
        ? { session: sessionPerm.value }
        : {}),
    },
  };
}

export async function revokeSessionGrantOf(
  env: Env,
  session: string,
  grant: string,
): Promise<SourceResult<void>> {
  return dropValue(await env.read(sessionGrantRevoke, { session, grant }));
}

export async function trustLocalToolOf(
  env: Env,
  path: string,
  sha256: string,
): Promise<SourceResult<void>> {
  return dropValue(await env.read(localToolTrust, { path, sha256 }));
}

export async function untrustLocalToolOf(
  env: Env,
  path: string,
): Promise<SourceResult<void>> {
  return dropValue(await env.read(localToolUntrust, { path }));
}

export async function addAllowRuleOf(
  env: Env,
  category: PermissionRuleCategory,
  pattern: string,
): Promise<SourceResult<void>> {
  const listed = await env.read(settingsList, {
    keys: [PERMISSION_RULES_SETTING_KEY],
  });
  if (!listed.ok) return listed;
  const entry = listed.value.settings.find(
    (one) => one.key === PERMISSION_RULES_SETTING_KEY,
  );
  const raw =
    entry !== undefined && "chosen" in entry
      ? entry.chosen
      : entry !== undefined && "default" in entry
        ? entry.default
        : DEFAULT_PERMISSION_RULES_SETTING;
  const parsed = permissionRulesSettingSchema.safeParse(raw);
  const current = parsed.success
    ? parsed.data
    : DEFAULT_PERMISSION_RULES_SETTING;
  const next = {
    ...current,
    global: [
      ...current.global,
      {
        id: newId("rul", env.now()),
        category,
        pattern,
        action: "allow" as const,
        source: "global" as const,
      },
    ],
  };
  const updated = await env.read(settingsUpdate, {
    changes: [
      { key: PERMISSION_RULES_SETTING_KEY, action: "set", value: next },
    ],
  });
  if (!updated.ok) return updated;
  if (updated.value.rejected.length > 0) {
    return { ok: false, code: "invalid_input" };
  }
  return { ok: true, value: undefined };
}

// ---------------------------------------------------------------- 얼굴 읽기

export function createFaceCache(env: Env): Memo<FaceDetails> {
  return memo<FaceDetails>(env.now, FACE_TTL_MS);
}

/** 이름·얼굴·자리 이름은 잠깐 기억한다. */
export async function readFace(
  env: Env,
  cache: Memo<FaceDetails>,
): Promise<SourceResult<AgentFace>> {
  const known = cache.get();
  if (known !== undefined) return { ok: true, value: known };
  const read = await env.read(agentRead, {
    agent: env.agent,
    ...(env.workspace === null ? {} : { workspace: env.workspace }),
  });
  if (!read.ok) return read;
  const { effective } = read.value;
  // 정의에는 workspace가 없다. 자리는 이 source의 workspace다.
  const workspace = env.workspace;
  const named = await workspaceNameOf(env, workspace);
  if (!named.ok) return named;
  const name = effective.name.value;
  const avatar = effective.avatar.value;
  const runtime = read.value.definition?.runtime;
  const face: AgentFace = {
    agent: env.agent,
    name,
    // 내장 coding agent와 기본 character avatar의 harness runtime agent는 그 제품 아이콘이다. 올린 이미지는 renderer가 읽을 수 있는 주소가 없어 이름 첫 글자로 그린다.
    avatar:
      (avatar.kind === "character"
        ? codingFaceOf(env.agent, runtime)
        : codingFaceOf(env.agent)) ??
      (avatar.kind === "character"
        ? avatar
        : { kind: "initial", text: name.slice(0, 1) }),
    workspace:
      workspace === null ? null : { kind: workspace.kind, name: named.value },
  };
  cache.set(face);
  return { ok: true, value: face };
}

// ---------------------------------------------------------------- 목록

export async function readSession(
  env: Env,
  session: string,
): Promise<SourceResult<WorkspaceSession>> {
  const read = await env.read(workspaceSessionRead, { session });
  return read.ok ? { ok: true, value: read.value.session } : read;
}

function statusOf(state: string | undefined): SessionStatus {
  return state === "waiting"
    ? "waiting"
    : state === "running"
      ? "working"
      : "idle";
}

/** 그 agent의 session 전부(archive 포함). 상태는 session snapshot에서 온다. */
export async function readSessions(
  env: Env,
): Promise<SourceResult<SessionEntry[]>> {
  const listed = await env.pages(
    workspaceSessionList,
    { agent: env.agent, workspace: env.workspace, archived: "include" },
    (out) => out.sessions,
  );
  if (!listed.ok) return listed;
  if (listed.value.length === 0) return { ok: true, value: [] };
  const snapshots = await env.read(sessionSnapshotsList, {
    sessions: listed.value.map((session) => session.id),
  });
  if (!snapshots.ok) return snapshots;
  const states = new Map(
    snapshots.value.snapshots.map((one) => [one.session, one.state]),
  );
  return {
    ok: true,
    value: listed.value.map(
      (session): SessionEntry => ({
        id: session.id,
        title: session.title,
        status: statusOf(states.get(session.id)),
        activeAt: session.last_active_at ?? env.nowIso(),
        archived: session.lifecycle === "archived",
      }),
    ),
  };
}

// ---------------------------------------------------------------- 관리

/** 첫 말을 보내기 전에 session을 연다. */
export async function openSession(
  env: Env,
  id: string,
  worktree?: string,
  credential?: string,
): Promise<SourceResult<{ state_seq: string }>> {
  const opened = await env.command(workspaceSessionOpen, {
    input: {
      id,
      agent: env.agent,
      workspace: env.workspace,
      ...(worktree === undefined ? {} : { worktree_id: worktree }),
      ...(credential === undefined ? {} : { credential }),
    },
    compare: {},
    key: `sessions-open-${id}`,
  });
  return opened.ok ? { ok: true, value: opened.value } : opened;
}

/** 계정을 가리키는 값: OAuth는 이메일(조직), API key는 마스킹 힌트. */
function identityOf(credential: {
  key_hint: string | null;
  account: { email: string | null; organization_name: string | null } | null;
}): string | null {
  const email = credential.account?.email ?? null;
  const organization = credential.account?.organization_name ?? null;
  if (email !== null) {
    return organization === null ? email : `${email} (${organization})`;
  }
  return organization ?? credential.key_hint;
}

/** session의 provider 계정 통로. 목록은 `providers/read`, 고정한 계정은 session 기록이다. */
export function sessionAccounts(env: Env): SessionAccounts {
  return {
    async list(provider) {
      const read = await env.read(providerRead, { provider });
      if (!read.ok) return read;
      const { credentials, name } = read.value.provider;
      return {
        ok: true,
        value: credentials.every((credential) => credential.kind === "none")
          ? []
          : credentials.map((credential): ProviderAccountView => {
              const identity = identityOf(credential);
              return {
                id: credential.id,
                title:
                  credential.label ??
                  identity ??
                  (credential.kind === "none" ? name : credential.id),
                detail: credential.label === null ? null : identity,
                active: credential.active,
              };
            }),
      };
    },
    async pinned(session) {
      const record = await readSession(env, session);
      return record.ok ? { ok: true, value: record.value.credentials } : record;
    },
    async change(session, credential) {
      const record = await readSession(env, session);
      if (!record.ok) return record;
      return dropValue(
        await env.command(changeSessionCredential, {
          input: { session, credential },
          compare: { state_seq: record.value.state_seq },
          key: `sessions-credential-${session}-${record.value.state_seq}-${credential}`,
        }),
      );
    },
  };
}

export async function archiveSessionOf(
  env: Env,
  session: string,
  options?: { readonly stopTurn?: boolean },
): Promise<SourceResult<void>> {
  const record = await readSession(env, session);
  if (!record.ok) return record;
  const stopTurn = options?.stopTurn === true;
  return dropValue(
    await env.command(archiveSession, {
      input: stopTurn ? { session, stop_turn: true } : { session },
      compare: { state_seq: record.value.state_seq },
      key: `sessions-archive-${session}-${record.value.state_seq}${stopTurn ? "-stop" : ""}`,
    }),
  );
}

export async function deleteSessionOf(
  env: Env,
  session: string,
): Promise<SourceResult<void>> {
  const record = await readSession(env, session);
  if (!record.ok) return record;
  return dropValue(
    await env.command(deleteSession, {
      input: { session },
      compare: { state_seq: record.value.state_seq },
      key: `sessions-delete-${session}-${record.value.state_seq}`,
    }),
  );
}
