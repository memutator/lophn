import { appGet } from "../../protocol/apps/apps.ts";
import { agentList } from "../../protocol/lophn-agent/agent-definitions.ts";
import { projectApi } from "../../protocol/projects/mod.ts";
import type { MemoryNames } from "../lophn-agent/memory/inject.ts";
import type { MemoryRef } from "../lophn-agent/memory/refs.ts";
import { type CoreCall, readOf } from "../lophn-agent/run-loop/core-call.ts";

// memory 항목은 앱·project·agent를 이름과 id로 적는다. 이름과 slug는 바뀌거나 지운 뒤 다시 쓰이므로, 싣는 때 id마다 지금 이름을
// 푼다(`memoryText`가 글 안의 id 옆에 붙인다). agent는 이것을 보고 사람에게 지금 이름으로 말하고, call에 slug를 쓰고, 지운 것의
// note를 지운다. 항목의 글은 고치지 않는다.

// prompt 안의 글이라 앞쪽만 푼다.
const MAX_IDS = 40;

export async function memoryNames(
  call: CoreCall,
  refs: readonly MemoryRef[],
): Promise<MemoryNames> {
  const picked = [...new Map(refs.map((ref) => [ref.id, ref])).values()]
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .slice(0, MAX_IDS);
  const names = new Map<string, { line: string; archived: boolean } | null>();
  let agents: Map<string, { name: string; handle: string }> | null | undefined;
  const agentOf = async (id: string) => {
    if (agents === undefined) {
      const listed = await readOf(call, agentList, {});
      agents = listed.ok
        ? new Map(listed.value.agents.map((row) => [row.agent, row]))
        : null;
    }
    return agents === null ? undefined : (agents.get(id) ?? null);
  };
  for (const ref of picked) names.set(ref.id, await nameOf(call, ref, agentOf));
  return names;
}

// 읽지 못한 id(not_found 밖의 오류)는 null이다. 지운 것으로 잘못 알리면 agent가 맞는 note를 지운다.
async function nameOf(
  call: CoreCall,
  ref: MemoryRef,
  agentOf: (
    id: string,
  ) => Promise<{ name: string; handle: string } | null | undefined>,
): Promise<{ line: string; archived: boolean } | null> {
  if (ref.kind === "app") {
    const read = await readOf(call, appGet, { app: ref.id as never });
    if (!read.ok) return gone(read.error.code, "app");
    const app = read.value.app;
    return {
      line: `app ${app.name}, slug ${app.slug}`,
      archived: app.status === "archived",
    };
  }
  if (ref.kind === "project") {
    const read = await readOf(call, projectApi.get, {
      project: ref.id as never,
    });
    if (!read.ok) return gone(read.error.code, "project");
    const project = read.value.project;
    return {
      line: `project ${project.title}, name ${project.name}`,
      archived: project.status === "archived",
    };
  }
  const agent = await agentOf(ref.id);
  if (agent === undefined) return null;
  return agent === null
    ? { line: "deleted agent", archived: false }
    : { line: `agent ${agent.name}, handle ${agent.handle}`, archived: false };
}

function gone(
  code: string,
  what: string,
): { line: string; archived: boolean } | null {
  return code === "not_found"
    ? { line: `deleted ${what}`, archived: false }
    : null;
}
