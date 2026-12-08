// jobs의 team 등록 file. writer·reader Worker가 import한다.
// jobs는 session 표와 agent·project·앱 이름 풀기를 모르므로 이 조립이 jobTargetsPort로 꽂는다.
// reader port는 등록마다 모아 모든 read가 같이 쓰므로(같은 key를 두 곳에 두면 기동 때 던진다)
// read를 가진 jobs/register.ts와 따로 둔다.
import { ok, type Result } from "../../../../base/mod.ts";
import type { Id } from "../../../../protocol/base/mod.ts";
import type { Sql, Tx } from "../../../../protocol/server/mod.ts";
import { loadActiveDeclaration } from "../../../apps/releases/store.ts";
import type { JobEventPolicy, JobTargets } from "../../../jobs/ports.ts";
import {
  jobEventPolicyPort,
  jobMachinePort,
  jobTargetsPort,
  jobZonePort,
} from "../../../jobs/ports.ts";
import { dataRootOf } from "../../../lophn-agent/agents/store.ts";
import {
  loadSession,
  workspaceOf,
} from "../../../lophn-agent/session/model.ts";
import {
  createSessionDirectory,
  workspaceDepsOf,
} from "../../../lophn-agent/workspaces/mod.ts";
import { readMachineIdSync } from "../../../machine/mod.ts";
import { objectGraphRead } from "../../../object-graph/ports.ts";
import {
  defineTxPort,
  type ReaderRegistration,
  snapshotPort,
} from "../../../storage/ledger/mod.ts";

type Query = Pick<Sql, "get" | "all">;

function targetsOf(sql: Query): JobTargets {
  return {
    creatorOf(session) {
      const row = loadSession({ sql }, session);
      return row === undefined
        ? undefined
        : { agent: row.agent, workspace: workspaceOf(row) };
    },
    // wiring/runs.ts의 agents.resolve와 같은 호출이다.
    resolveAgent(address) {
      return createSessionDirectory({
        ...workspaceDepsOf(sql),
        publish: () => {},
        sql: () => sql,
      }).resolveAddress(address);
    },
    resolveApp(ref) {
      const found = workspaceDepsOf(sql).apps.appByName(ref);
      return found.ok ? ok(found.value.id) : found;
    },
  };
}

// event 때의 판정.
function eventPolicyOf(holder: {
  sql: Query;
  port: Tx["port"];
}): JobEventPolicy {
  const sql = holder.sql;
  return {
    resolveSource(ref) {
      const found = workspaceDepsOf(sql).apps.appByName(ref);
      return found.ok
        ? ok({ app: found.value.id, slug: found.value.name })
        : found;
    },
    declares(app, event) {
      // 보관한 앱은 event를 내지 못한다.
      if (
        holder.port(objectGraphRead).state({ kind: "app", id: app }) !==
        "active"
      ) {
        return false;
      }
      const active = loadActiveDeclaration(sql, app);
      return (
        active.ok &&
        active.value !== null &&
        (active.value.declaration.events ?? []).some(
          (declared) => declared.name === event,
        )
      );
    },
    drivenSession(session) {
      const row = sql.get(
        "SELECT spawned_by, called_from_kind FROM sessions WHERE id = ?",
        [session],
      );
      if (row === undefined) return true;
      if (row["spawned_by"] !== null || row["called_from_kind"] !== null) {
        return true;
      }
      // run 입력(unattended 사람 메시지)을 받은 session은 사람이 연 것이 아니다.
      return (
        sql.get(
          "SELECT 1 AS found FROM messages WHERE session = ? AND from_kind = 'human' AND unattended = 1 LIMIT 1",
          [session],
        ) !== undefined
      );
    },
  };
}

// 이 기계의 id는 Worker마다 처음 한 번 읽어 둔다(복사·이름 바꾸기는 기동 때 맞춰지고 도는 동안 바뀌지 않는다). 읽지 못하면 다음에 다시 읽는다.
function machineReader(): (sql: Query) => { id(): Result<Id<"mch">> } {
  let known: Id<"mch"> | undefined;
  return (sql) => ({
    id() {
      if (known !== undefined) return ok(known);
      const root = dataRootOf(sql, undefined);
      if (!root.ok) return root;
      const read = readMachineIdSync(root.value);
      if (read.ok) known = read.value;
      return read;
    },
  });
}

export function createCoreRegistration() {
  const machineOf = machineReader();
  return {
    ports: [
      defineTxPort(jobMachinePort, (tx) => machineOf(tx.sql)),
      defineTxPort(jobTargetsPort, (tx) => targetsOf(tx.sql)),
      defineTxPort(jobEventPolicyPort, (tx) => eventPolicyOf(tx)),
      defineTxPort(jobZonePort, () => ({
        zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
      })),
    ],
  };
}

export function createReaderRegistration(): ReaderRegistration {
  const machineOf = machineReader();
  return {
    reads: [],
    ports: new Map<unknown, unknown>([
      [jobMachinePort, snapshotPort((snapshot) => machineOf(snapshot.sql))],
      [jobTargetsPort, snapshotPort((snapshot) => targetsOf(snapshot.sql))],
      [jobEventPolicyPort, snapshotPort((snapshot) => eventPolicyOf(snapshot))],
    ]),
  };
}
