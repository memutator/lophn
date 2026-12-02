// 사람이 화면에서 하는 일을 route 하나와 기다림으로 옮긴 helper다. flow의 단계는 test file에 쓴다.
import {
  type AgentId,
  connectProvider,
  lophnIdOf,
  modelDefaultChange,
  type Workspace,
  workspaceSessionOpen,
  sendMessage,
  stopTurn as stopTurnRoute,
  turnList,
  turnRead,
  type TurnRecord,
} from "../../../packages/protocol/lophn-agent/mod.ts";
import { turnRequestDecide } from "../../../packages/protocol/approvals/mod.ts";
import { sessionSnapshotsList } from "../../../packages/protocol/events/mod.ts";
import { projectApi } from "../../../packages/protocol/projects/mod.ts";
import { platformHealth } from "../../../packages/protocol/server/mod.ts";
import { CallError, type Core } from "./mod.ts";

export type Turn = TurnRecord;

const WAIT_MS = 30_000;
const POLL_MS = 50;
const MODEL_NAME = "claude-sonnet-4-5";

// 신호를 읽는 조건이 맞을 때까지 되풀이한다. 맞으면 즉시 돌아오고 제한 시간이 지나면 무엇을 기다렸는지 담아 실패한다.
export async function until<T>(
  what: string,
  read: () => Promise<T | undefined>,
  timeoutMs = WAIT_MS,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastUnavailable: CallError | undefined;
  for (;;) {
    let value: T | undefined;
    try {
      value = await read();
      lastUnavailable = undefined;
    } catch (error) {
      // 바쁜 기계에서 reader 격리·재기동이나 queue 순간 포화로 오는 일시 unavailable은 기한까지 다시 묻는다.
      if (error instanceof CallError && error.code === "unavailable") {
        lastUnavailable = error;
      } else {
        throw error;
      }
    }
    if (value !== undefined) return value;
    if (Date.now() > deadline) {
      const detail =
        lastUnavailable === undefined
          ? ""
          : ` (마지막 오류: ${lastUnavailable.message})`;
      throw new Error(`${timeoutMs}ms 안에 ${what}이(가) 되지 않았다${detail}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

// agent runtime child가 ready가 될 때까지 기다린다. provider·project 폴더·MCP·skill이 바뀌어도 child는 다시 뜨지 않는다.
export async function settle(core: Core): Promise<void> {
  await until("agent runtime이 ready가 됨", async () => {
    const health = await core.call(platformHealth, {});
    const runtime = health.observations.find(
      (item) => item.component === "agent-runtime",
    );
    return runtime?.available ? true : undefined;
  });
}

// key 없는 provider는 custom 정의(auth none)로, key가 있으면 secret을 먼저 올리고 api_key로 연결한다.
export async function connectFakeProvider(
  core: Core,
  fake: { url: string },
  options: { key?: string } = {},
): Promise<{ provider: string }> {
  const provider = core.ids.newId("pvd");
  const key = options.key;
  const secret = `provider.crd_${provider.slice("pvd_".length)}`;
  if (key !== undefined) {
    const put = await core.upload(secret, new TextEncoder().encode(key));
    if (!put.ok) throw new Error(`secrets/put: ${put.error.code}`);
  }
  await core.call(connectProvider, {
    id: provider,
    name: "fake",
    definition: {
      key: "anthropic",
      display_name: "Fake Anthropic",
      protocols: ["anthropic-messages"],
      auth_kinds: [key === undefined ? "none" : "api_key"],
      models_endpoint: null,
      oauth: null,
      revision: "e2e",
    },
    endpoint: fake.url,
    protocol: "anthropic-messages",
    auth_kind: key === undefined ? "none" : "api_key",
    credential: key === undefined ? null : { secret },
  });
  await core.call(modelDefaultChange, {
    default: { provider, model_name: MODEL_NAME, option_values: {} },
  });
  return { provider };
}

function slug(folder: string): string {
  const last = folder.split("/").filter(Boolean).pop() ?? "project";
  const name = last
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return /^[a-z]/.test(name) ? name : `p-${name}`;
}

export async function openProject(
  core: Core,
  folder: string,
  name?: string,
): Promise<{ project: string }> {
  const project = core.ids.newId("prj");
  const title = name ?? slug(folder);
  await core.call(projectApi.register, {
    id: project,
    name: title,
    title,
    purpose: "",
    folders: [{ path: folder, description: "" }],
  });
  return { project };
}

// agent와 workspace로 session 하나를 연다. workspace가 없으면 home이다.
export async function openWorkspaceSession(
  core: Core,
  agent: AgentId,
  workspace: Workspace | null = null,
): Promise<string> {
  const id = core.ids.newId("ses");
  await core.call(workspaceSessionOpen, { id, agent, workspace });
  return id;
}

// 그 workspace의 lophn으로 session 하나를 연다. workspace가 없으면 Home의 lophn이다.
export function openLophnSession(
  core: Core,
  workspace: Workspace | null = null,
): Promise<string> {
  return openWorkspaceSession(core, lophnIdOf(workspace), workspace);
}

export async function say(
  core: Core,
  session: string,
  text: string,
): Promise<{ message: string }> {
  const sent = await core.call(sendMessage, {
    id: core.ids.newId("msg"),
    session,
    content: [{ type: "text", text }],
    delivery: "next_turn",
    refs: [],
  });
  return { message: sent.message };
}

// 시작한 순서대로다.
export async function turnsOf(core: Core, session: string): Promise<Turn[]> {
  const { turns } = await core.call(turnList, { session });
  return [...turns].sort((a, b) =>
    a.started_at === b.started_at
      ? a.id.localeCompare(b.id)
      : a.started_at.localeCompare(b.started_at),
  );
}

// index번째(0부터, 시작한 순서) turn이 끝날 때까지 기다려 그 turn을 돌려준다.
export async function waitTurnEnd(
  core: Core,
  session: string,
  index = 0,
): Promise<Turn> {
  return await until(`turn ${index}이 끝남`, async () => {
    const turn = (await turnsOf(core, session))[index];
    return turn?.state === "finished" ? turn : undefined;
  });
}

// waitTurnEnd와 같되 turn이 묻는 request마다 choice로 답하며 기다린다. 묻는 것이 이 test가 보려는 것이 아닐 때 쓴다(묻는 규칙은 approval 쪽 test의 일이다).
export async function waitTurnEndAnswering(
  core: Core,
  session: string,
  choice: "once" | "reject" = "once",
  index = 0,
): Promise<Turn> {
  const answered = new Set<string>();
  return await until(`turn ${index}이 끝남`, async () => {
    const turn = (await turnsOf(core, session))[index];
    if (turn?.state === "finished") return turn;
    const { snapshots } = await core.call(sessionSnapshotsList, {
      sessions: [session],
    });
    for (const request of snapshots[0]?.turn_requests ?? []) {
      if (answered.has(request.id)) continue;
      answered.add(request.id);
      await decide(core, session, request.id, choice);
    }
    return undefined;
  });
}

export async function waitPermission(
  core: Core,
  session: string,
): Promise<{ request: string }> {
  return await until("권한 요청이 옴", async () => {
    const { snapshots } = await core.call(sessionSnapshotsList, {
      sessions: [session],
    });
    const request = snapshots[0]?.turn_requests[0];
    return request === undefined ? undefined : { request: request.id };
  });
}

// waitPermission의 짝이다. session helper 한도(열 개)는 흐름을 옮기는 helper를 세는 것이고, 이 helper는 같은 snapshot을 읽을 뿐이라 센 수에 넣지 않는다.
export async function waitQuestion(
  core: Core,
  session: string,
): Promise<{ turn: string; tool_call: string }> {
  return await until("질문이 옴", async () => {
    const { snapshots } = await core.call(sessionSnapshotsList, {
      sessions: [session],
    });
    const question = snapshots[0]?.questions[0];
    return question === undefined
      ? undefined
      : { turn: question.turn, tool_call: question.tool_call };
  });
}

export async function decide(
  core: Core,
  session: string,
  request: string,
  choice: "once" | "always" | "reject",
): Promise<void> {
  await core.call(turnRequestDecide, {
    session,
    request,
    choice: { kind: choice },
  });
}

export async function stopTurn(core: Core, turn: string): Promise<void> {
  const { turn: current } = await core.call(turnRead, { turn });
  await core.call(
    stopTurnRoute,
    { turn, request_key: core.ids.newId("key"), reason: "user_stopped" },
    { state_seq: current.state_seq },
  );
}
