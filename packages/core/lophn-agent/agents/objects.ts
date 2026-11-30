import { ok } from "../../../base/mod.ts";
import type { AgentId } from "../../../protocol/lophn-agent/mod.ts";
import type { ObjectDeclarations, Query } from "../../object-graph/declare.ts";
import type { AgentDirectory } from "./directory.ts";

// agent는 정의 file(`<data>/agents/<agt>.md`)에 산다. 앱·workspace 조회는 core main이 꽂는 directory다(layers: 이 module은
// 앱 module을 모른다). file은 tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 사라지므로 이 kind의 `erase`는 비어 있다:
// 정의 file과 옛 avatar 이미지, MCP secret은 commit 뒤 정리(`wiring/agent-delete.ts`)가 지운다. session·job·memory는 그 kind를
// 가리키는 선언이 같은 tx에서 지운다. 사람의 `agent.delete`는 lophn과 내장 coding agent를 자기 검사에서 막는다.
export function agentObjects(deps: {
  directory: (sql: Query) => AgentDirectory;
}): ObjectDeclarations {
  return {
    kinds: [
      {
        kind: "agent",
        lives: "file",
        lifecycle: ["delete", "rename"],
        label(q, id) {
          const info = deps.directory(q).agent(id as AgentId);
          return info === null ? null : `${info.name} (@${info.handle})`;
        },
        // cascade로 지워지는 kind는 `erase`가 있어야 하지만 tx 안에서 할 일이 없다(file은 commit 뒤 정리가 지운다).
        erase: () => ok(undefined),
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
        // 앱의 lophn은 정의 file을 쓴 뒤에만 센다. 쓰지 않았으면 지울 것도 없다.
        find: (q, target) =>
          deps
            .directory(q)
            .agents()
            .filter(
              (info) =>
                info.defined &&
                info.workspace?.kind === "app" &&
                info.workspace.id === target,
            )
            .map((info) => ({ id: info.id, label: info.name })),
      },
    ],
  };
}
