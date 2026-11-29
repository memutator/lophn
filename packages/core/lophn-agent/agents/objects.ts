import { ok } from "../../../base/mod.ts";
import {
  type AgentId,
  agentDelete,
  isLophn,
} from "../../../protocol/lophn-agent/mod.ts";
import { platformEntryUrl } from "../../install-and-update/mod.ts";
import type { ObjectDeclarations, Query } from "../../object-graph/declare.ts";
import type { AgentDirectory } from "./directory.ts";
import type { AgentFileSystem } from "./ports.ts";
import { agentSlotOf, createAgentStore, dataRootOf } from "./store.ts";

// 동기 file API는 core 프로세스의 module graph에 정적으로 두지 않는다. adapter는 URL로 연다.
const NODE_AGENT_FILES = platformEntryUrl(import.meta.url, "agentNodeFs").href;
const { createNodeAgentFiles } = (await import(NODE_AGENT_FILES)) as {
  createNodeAgentFiles(): AgentFileSystem;
};

// agent는 정의 file(`<data>/agents/<agt>.md`)에 산다. 앱·workspace 조회는 core main이 꽂는 directory다(layers: 이 module은
// 앱 module을 모른다). 지움은 `agent.delete` 그대로다: 그 안에서 그 agent의 session·job·memory·이미지가 같이 간다.
export function agentObjects(deps: {
  directory: (sql: Query) => AgentDirectory;
}): ObjectDeclarations {
  return {
    kinds: [
      {
        kind: "agent",
        lives: "file",
        lifecycle: ["delete", "rename"],
        label: (q, id) => deps.directory(q).agent(id as AgentId)?.name ?? null,
        erase(tx, id) {
          const root = dataRootOf(tx.sql, undefined);
          if (!root.ok) return root;
          const store = createAgentStore(createNodeAgentFiles(), root.value);
          const slot = agentSlotOf(root.value, id);
          const file = store.read(slot);
          if (!file.ok) return file;
          if (file.value === null) return ok(undefined);
          // 앱의 lophn은 `agentDelete`가 막으므로 앱과 함께 정의 file을 직접 지운다.
          if (isLophn(id)) return store.remove(slot);
          const removed = tx.call(
            agentDelete,
            { agent: id as AgentId },
            { hash: file.value.hash },
          );
          return removed.ok ? ok(undefined) : removed;
        },
      },
    ],
    files: [
      {
        name: "lophn-agent.agents.workspace",
        from: "agent",
        to: "app",
        by: "id",
        place: "<data>/agents/<id>.md의 workspace",
        on_delete: "cascade",
        // 보관한 앱 범위의 agent는 새 session을 못 연다.
        on_archive: "pause",
        find: (q, target) =>
          deps
            .directory(q)
            .agents()
            .filter(
              (info) =>
                info.workspace?.kind === "app" && info.workspace.id === target,
            )
            .map((info) => ({ id: info.id, label: info.name })),
      },
    ],
  };
}
