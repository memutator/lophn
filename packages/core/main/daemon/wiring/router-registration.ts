// Router의 writer·reader Worker 쪽 등록 file이다. Worker가 팀 등록 file로 import하면 Router가 쓸 바깥 구현
// (session 목록, 입력 transport)을 이 file이 끼운다. main thread의 wiring은 router.ts다.

import { err, ok } from "../../../../base/mod.ts";
import type { Tx } from "../../../../protocol/server/mod.ts";
import { runHarnessChoice, runOrigin } from "../../../coordinator/store.ts";
import { dataRootOf } from "../../../lophn-agent/agents/store.ts";
import {
  createLophnInputTransport,
  interruptRunningTurns,
  publishAfterCommit,
} from "../../../lophn-agent/run-loop/mod.ts";
import { createHarnessInputTransport } from "../../../lophn-agent/session/mod.ts";
import { sessionStateOf } from "../../../lophn-agent/session/state.ts";
import {
  createReceivedRecorder,
  createSessionDirectory,
  SESSION_END_DEPS,
  workspaceDepsOf,
} from "../../../lophn-agent/workspaces/mod.ts";
import { readMachineIdSync } from "../../../machine/mod.ts";
import { projectByIdentity } from "../../../projects/lookups.ts";
import { loadProject } from "../../../projects/registry/mod.ts";
import {
  callSignals,
  createCallStore,
  createMailOutbox,
  createMailSeen,
  createRouterReaderRegistration,
  createRouterRegistration,
  installRouterEnvironment,
  type RouterEnvironment,
} from "../../../router/mod.ts";
import { transportBySession } from "../../../router/router.ts";
import { afterCommit } from "../../../storage/ledger/after-commit.ts";
import { lastAnswerOf } from "./last-answer.ts";

const announce = (tx: Tx, topic: string, data: unknown) =>
  tx.port(afterCommit).push(topic, data);

import type { Id } from "../../../../protocol/base/ids.ts";
import { AGENT_EVENT_TOPIC } from "../../../lophn-agent/run-loop/topics.ts";

const environment: RouterEnvironment = {
  deps(view, who) {
    const workspaces = workspaceDepsOf(view.sql);
    const directory = {
      ...createSessionDirectory({
        ...workspaces,
        // 새 session의 SessionStarted는 commit 뒤에 Bus로 낸다.
        publish: (event) => {
          // GUI coordinator는 session 목록에 없어 창에서 부모를 따라가면 첫 화면에 background 줄이 샌다.
          const origin =
            event.type === "SessionStarted" && event.payload.spawned_by
              ? runOrigin(view.sql, event.session)
              : undefined;
          const message =
            origin === undefined
              ? event
              : {
                  ...event,
                  payload: {
                    ...event.payload,
                    workflow_id: origin.workflow,
                    workflow_run: origin.run,
                  },
                };
          view.port(afterCommit).push(AGENT_EVENT_TOPIC, message);
        },
        sql: () => view.sql,
        // 다른 컴퓨터가 팀원을 끝내면(연 기계의 `session end`, 팀원이 도는 기계의 보관) 사람의 archive처럼 닫는다.
        end: SESSION_END_DEPS,
      }),
      projectOfIdentity: (identity: string) =>
        projectByIdentity(view.sql, identity) as Id<"prj"> | null,
      identityOfProject(project: string) {
        const found = workspaces.projects.projectByName(project);
        if (found === null) {
          return err({
            code: "not_found" as const,
            message: "project not found",
          });
        }
        const loaded = loadProject(view.sql, found.id);
        if (!loaded.ok) return loaded;
        return loaded.value === null
          ? err({ code: "not_found" as const, message: "project not found" })
          : ok(loaded.value.identity as Id<"pri">);
      },
    };
    const { record } = createReceivedRecorder({ principal: who });
    // lophn session은 run-loop의 queue가, harness session은 host의 queue가 받는다.
    const transport = transportBySession({
      lophn: createLophnInputTransport({ record }),
      harness: createHarnessInputTransport({ record }),
    });
    return {
      directory,
      spawnHarnessChoice(parent, agent) {
        return agent.workspace?.kind === "project"
          ? runHarnessChoice(view.sql, parent, agent.workspace.id, agent.agent)
          : undefined;
      },
      transport,
      store: createCallStore(),
      outbox: createMailOutbox(),
      seen: createMailSeen(),
      // writer Worker 안에서 data root의 machine.json을 읽는다. core는 켤 때 그 file을 만든다.
      self: () => {
        const root = dataRootOf(view.sql, undefined);
        const machine = root.ok ? readMachineIdSync(root.value) : root;
        if (!machine.ok) throw new Error(machine.error.message);
        return machine.value;
      },
      announce,
      // program이 다른 컴퓨터로 넘긴 call(엔진의 step)의 뒤처리 자리다. 그런 call을 내는 엔진이 없어 할 일이 없다.
      steps: { failed: () => ok(undefined), changed: () => {} },
    };
  },
  // turn의 mode는 시작 때 정해져 바뀌지 않는다.
  unattendedTurn: (view, turn) =>
    view.sql.get("select mode from turns where id = ?", [turn])?.["mode"] ===
    "unattended",
  interruptRunningTurns: (tx, notify) =>
    interruptRunningTurns(tx, publishAfterCommit, "restarted", undefined, {
      signals: callSignals,
      notify,
    }),
  describe: (view, target) => ({
    state: sessionStateOf(view.sql, target.session).state,
    last_answer: lastAnswerOf(view, target.session),
  }),
};

installRouterEnvironment(environment);

export const createCoreRegistration = createRouterRegistration;
export const createReaderRegistration = createRouterReaderRegistration;
