// agent를 지운 뒤의 정리 등록이다. 그 agent의 session·job·memory는 object graph가 `agent.delete`와 같은 tx에서 지우고
// (각 module의 `objects.ts`), 이 파일은 tx 안에서 지울 수 없는 것을 commit 뒤 정리로 `ctx.objects`에 등록한다:
// 정의 file과 옛 avatar 이미지, MCP secret(`mcp.<agt_id>.*`, `mcp-oauth.<agt_id>.*`). session file은 session kind의 정리가 한다.
// 정의 file을 tx 안에서 지우면 뒤 참조의 실패로 tx가 되돌아가도 file만 사라지므로 commit 뒤에 지운다.
import { rm } from "node:fs/promises";
import { err, ok, type Result } from "../../../../base/mod.ts";
import { staleImagePaths } from "../../../lophn-agent/agents/avatar-asset.ts";
import { agentSlotOf } from "../../../lophn-agent/agents/store.ts";
import type { WiringFactory } from "./context.ts";

export const agentDeleteWiring: WiringFactory = () => ({
  name: "agent-delete",
  build(ctx) {
    const secretsOf = (agent: string): Result<string[]> => {
      const names = ctx.secretStore.names();
      if (!names.ok) return names;
      const prefixes = [`mcp.${agent}.`, `mcp-oauth.${agent}.`];
      return ok(
        names.value.filter((name) =>
          prefixes.some((prefix) => name.startsWith(prefix)),
        ),
      );
    };

    ctx.objects.cleanup({
      kind: "agent",
      name: "agents.files",
      on: "removed",
      async run(id) {
        const slot = agentSlotOf(ctx.root.path, id);
        try {
          for (const path of [
            `${slot.folder}/${slot.file}`,
            ...staleImagePaths(slot.folder, id, undefined),
          ]) {
            await rm(path, { force: true });
          }
          return ok(undefined);
        } catch (thrown) {
          return err({ code: "unavailable", message: String(thrown) });
        }
      },
    });

    ctx.objects.cleanup({
      kind: "agent",
      name: "agents.mcp-secrets",
      on: "removed",
      async run(id) {
        const found = secretsOf(id);
        if (!found.ok) return found;
        let failure: string | null = null;
        for (const name of found.value) {
          const deleted = await ctx.secretStore.delete(name);
          if (!deleted.ok) failure = `${name}: ${deleted.error.message}`;
        }
        return failure === null
          ? ok(undefined)
          : err({ code: "unavailable", message: failure });
      },
      preview(id) {
        const found = secretsOf(id);
        return Promise.resolve(
          found.ok && found.value.length > 0
            ? { label: "MCP secret", count: found.value.length }
            : null,
        );
      },
    });

    return ok({});
  },
});
