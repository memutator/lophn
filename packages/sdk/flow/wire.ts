// flow process와 core의 stdin·stdout 통로와 host port다.
// 원본은 packages/protocol/workflows/flow-wire.ts다. SDK는 protocol을 import하지 않아
// 모양을 손으로 옮겼다. 모양이 어긋나면 host가 요청을 값 오류로 돌려보낸다.
import process from "node:process";

export type OutcomeReason =
  | "invalid_input"
  | "not_found"
  | "forbidden"
  | "unauthorized"
  | "conflict"
  | "unavailable"
  | "internal"
  | "cancelled"
  | "interrupted"
  | "stalled"
  | "model_error";

export type Outcome<T = unknown> =
  | { ok: true; result: T }
  | {
      ok: false;
      reason: OutcomeReason;
      message: string;
      session?: string;
    };

export type SoftOutput = {
  summary: string;
  refs?: string[];
  data?: unknown;
};

export type CheckpointKind = "step" | "agent" | "human" | "workflow" | "tool";
export type CheckpointState =
  | "started"
  | "completed"
  | "failed"
  | "interrupted";

export type Checkpoint = {
  instance: string;
  key: string;
  kind: CheckpointKind;
  state: CheckpointState;
  handle_ref: string | null;
  output: unknown | null;
  error: {
    reason: OutcomeReason;
    message: string;
    session?: string;
  } | null;
  started_at: string;
  finished_at: string | null;
};

// workspace가 없으면 이 workflow의 project다.
export type AgentAddress = {
  agent: string;
  workspace?: { project: string } | { app: string };
};

export type AgentMode = "turn" | "report";
export type SessionChoice = "new" | "same" | (string & {});
export type SessionOpenMode = "tab" | "background";
export type WorktreePolicy = "new" | "inherit";
export type WorktreeRef = WorktreePolicy | (string & {});

export type CreateWorktreeRequest = {
  branch?: string;
  base?: string;
  label?: string;
  key?: string;
};

export type CreatedWorktree = {
  id: string;
  branch: string | null;
  path: string;
  label: string;
};

export type EventWorkspaceFilter =
  | string
  | { kind: "project" | "app"; id: string };

export type EventFilter = {
  source: string;
  event: string;
  workspace?: EventWorkspaceFilter;
};

export type FlowEvent<T = unknown> = {
  source: string;
  event: string;
  payload: T;
};

export type EventHandler<T = unknown> = (
  event: FlowEvent<T>,
) => void | Promise<void>;

export type AgentRequest = {
  agent: AgentAddress;
  prompt: string;
  input?: unknown;
  schema?: Record<string, unknown>;
  key?: string;
  mode?: AgentMode;
  session?: SessionChoice;
  open?: SessionOpenMode;
  worktree?: WorktreeRef;
  // 새 session이 쓸 provider 계정과 Claude Code·Codex 계정(id·이름·이메일). 없으면 그때의 active다.
  credential?: string;
  harness_account?: string;
  harness_choice?: string;
  step?: string;
  on?: string;
  signal?: AbortSignal;
};

export type HumanRequest = {
  with: AgentAddress | string;
  prompt: string;
  input?: unknown;
  step?: string;
  key?: string;
  session?: SessionChoice;
  open?: SessionOpenMode;
  worktree?: WorktreeRef;
  signal?: AbortSignal;
};

export type WorkflowRequest = {
  workflow: string;
  input?: string;
  inputs?: Record<string, unknown>;
  key?: string;
  signal?: AbortSignal;
};

export type ToolRequest = {
  app: string;
  tool: string;
  input?: unknown;
  key?: string;
  signal?: AbortSignal;
};

export type ReportRequest = {
  step: string;
  text: string;
  refs?: string[];
  data?: unknown;
  next?: string;
};

export type EscalateRequest = {
  step: string;
  reason: string;
};

export type WireRequestBody =
  | { type: "step_begin"; key: string }
  | { type: "step_end"; key: string; outcome: Outcome }
  | {
      type: "agent";
      key: string;
      agent: AgentAddress;
      prompt: string;
      input?: unknown;
      schema?: Record<string, unknown>;
      mode?: AgentMode;
      session?: SessionChoice;
      open?: SessionOpenMode;
      worktree?: WorktreeRef;
      credential?: string;
      harness_account?: string;
      harness_choice?: string;
      step?: string;
      on?: string;
      cancel_id?: string;
    }
  | {
      type: "human";
      key: string;
      with: AgentAddress;
      prompt: string;
      input?: unknown;
      step?: string;
      session?: SessionChoice;
      open?: SessionOpenMode;
      worktree?: WorktreeRef;
      cancel_id?: string;
    }
  | {
      type: "worktree_create";
      key: string;
      branch?: string;
      base?: string;
      label?: string;
    }
  | {
      type: "workflow";
      key: string;
      workflow: string;
      input?: string;
      inputs?: Record<string, unknown>;
      cancel_id?: string;
    }
  | {
      type: "tool";
      key: string;
      app: string;
      tool: string;
      input?: unknown;
      cancel_id?: string;
    }
  | { type: "cancel"; cancel_id: string }
  | {
      type: "subscribe";
      subscription_id: string;
      source: string;
      event: string;
      workspace?: EventWorkspaceFilter;
    }
  | { type: "unsubscribe"; subscription_id: string }
  | {
      type: "report";
      step: string;
      text: string;
      refs?: string[];
      data?: unknown;
      next?: string;
    }
  | {
      type: "escalate";
      step?: string;
      reason: string;
    };

type StartLine = {
  type: "start";
  instance: string;
  input: string;
  inputs?: Record<string, unknown>;
  checkpoints?: Checkpoint[];
  worktree?: string | null;
};

type ResponseLine = {
  type: "response";
  id: string;
  outcome: Outcome;
};

export type EventLine = {
  type: "event";
  subscription_id: string;
  source: string;
  event: string;
  payload: unknown;
};

type HostLine = ResponseLine | EventLine;

export type FlowPort = {
  instance: string;
  input: string;
  inputs: Readonly<Record<string, unknown>>;
  checkpoints: readonly Checkpoint[];
  worktree: string | null;
  request(body: WireRequestBody): Promise<Outcome>;
  registerEventListener(
    subscriptionId: string,
    handler: (event: FlowEvent) => void,
  ): () => void;
};

export type ParsedStart = {
  instance: string;
  input: string;
  inputs: Readonly<Record<string, unknown>>;
  checkpoints: readonly Checkpoint[];
  worktree: string | null;
};

function isValidCheckpoint(value: unknown): value is Checkpoint {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const cp = value as Record<string, unknown>;
  return (
    typeof cp.instance === "string" &&
    typeof cp.key === "string" &&
    typeof cp.kind === "string" &&
    typeof cp.state === "string"
  );
}

export function parseStartLine(
  line: string,
): { ok: true; value: ParsedStart } | { ok: false; message: string } {
  let start: StartLine;
  try {
    start = JSON.parse(line);
  } catch {
    return { ok: false, message: "flow: first line is not JSON" };
  }
  if (
    start?.type !== "start" ||
    typeof start.instance !== "string" ||
    typeof start.input !== "string" ||
    (start.inputs !== undefined &&
      (typeof start.inputs !== "object" ||
        start.inputs === null ||
        Array.isArray(start.inputs))) ||
    (start.checkpoints !== undefined &&
      (!Array.isArray(start.checkpoints) ||
        !start.checkpoints.every(isValidCheckpoint)))
  ) {
    return { ok: false, message: "flow: first line is not a start message" };
  }
  return {
    ok: true,
    value: {
      instance: start.instance,
      input: start.input,
      inputs: Object.freeze({ ...(start.inputs ?? {}) }),
      checkpoints: Object.freeze([...(start.checkpoints ?? [])]),
      worktree: typeof start.worktree === "string" ? start.worktree : null,
    },
  };
}

// process -> core 한 줄 상한이다. flow-host의 FLOW_LINE_MAX_BYTES와 같은 값이다.
const LINE_MAX_BYTES = 1024 * 1024;

export const FLOW_PORT = Symbol.for("lophn.flow");

type Store = Record<symbol, unknown>;

export function currentPort(): FlowPort | undefined {
  const port = (globalThis as Store)[FLOW_PORT];
  return port && typeof port === "object" ? (port as FlowPort) : undefined;
}

const pending = new Map<string, (outcome: Outcome) => void>();
const eventListeners = new Map<string, (event: FlowEvent) => void>();
let nextId = 0;
let writing = Promise.resolve();
let writes = 0;
let wake: (() => void) | null = null;

function fail(code: number, message: string): never {
  console.error(message);
  process.exit(code);
}

function valueError(message: string): Outcome {
  return { ok: false, reason: "invalid_input", message };
}

// entry.ts가 flow.ts를 import하기 전에 process.stdout.write를 stderr로 돌린다. 통로는 이 module을
// 읽을 때 잡아 둔 원래 write만 쓴다. entry.ts가 이 module을 먼저 import하므로 잡기가 돌리기보다 앞선다.
const writeToCore = process.stdout.write.bind(process.stdout);

// node stream의 write는 한 번에 bytes를 다 받는다. callback이 flush를 알려 준다.
function writeAll(bytes: Uint8Array): Promise<void> {
  return new Promise((settle, reject) => {
    writeToCore(bytes, (error?: Error | null) =>
      error ? reject(error) : settle(),
    );
  });
}

function request(body: WireRequestBody): Promise<Outcome> {
  const id = String(++nextId);
  let bytes: Uint8Array;
  try {
    bytes = new TextEncoder().encode(JSON.stringify({ ...body, id }) + "\n");
  } catch (error) {
    return Promise.resolve(
      valueError(
        `request is not JSON: ${error instanceof Error ? error.message : error}`,
      ),
    );
  }
  // 넘는 줄을 보내면 host가 통로가 깨진 줄로 보고 process를 죽인다.
  if (bytes.length > LINE_MAX_BYTES) {
    return Promise.resolve(valueError("request is over 1 MiB"));
  }
  return new Promise((resolve) => {
    pending.set(id, resolve);
    writes++;
    writing = writing
      .then(() => writeAll(bytes))
      .catch((error) => fail(1, `stdout write failed: ${error}`))
      .finally(() => {
        writes--;
        wake?.();
      });
  });
}

function registerEventListener(
  subscriptionId: string,
  handler: (event: FlowEvent) => void,
): () => void {
  eventListeners.set(subscriptionId, handler);
  return () => {
    if (eventListeners.get(subscriptionId) === handler) {
      eventListeners.delete(subscriptionId);
    }
  };
}

function onLine(line: string): void {
  let message: HostLine;
  try {
    message = JSON.parse(line);
  } catch {
    console.error("flow: ignored a line that is not JSON");
    return;
  }
  if (message?.type === "response") {
    const resolve = pending.get(message.id);
    if (!resolve) {
      console.error("flow: ignored an unknown response id");
      return;
    }
    pending.delete(message.id);
    resolve(message.outcome);
    wake?.();
    return;
  }
  if (message?.type === "event") {
    const listener = eventListeners.get(message.subscription_id);
    if (!listener) return;
    try {
      listener({
        source: message.source,
        event: message.event,
        payload: message.payload,
      });
    } catch (error) {
      console.error("flow: event handler error:", error);
    }
    return;
  }
  console.error("flow: ignored an unknown line");
}

async function readLines(onFirst: (line: string) => void): Promise<void> {
  let buffer = "";
  let first = true;
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    buffer += chunk;
    for (let i = buffer.indexOf("\n"); i >= 0; i = buffer.indexOf("\n")) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 1);
      if (first) {
        first = false;
        onFirst(line);
      } else onLine(line);
    }
  }
  // core가 죽어도 process가 고아로 남지 않게 한다. 기다리던 요청은 버린다.
  fail(1, "stdin closed");
}

// 첫 줄(start)을 받고 port를 놓은 뒤 resolve한다. 그 뒤 줄은 response/event로 읽는다.
export function connect(): Promise<void> {
  return new Promise((resolve) => {
    void readLines((line) => {
      const parsed = parseStartLine(line);
      if (!parsed.ok) return fail(2, parsed.message);
      const port: FlowPort = {
        ...parsed.value,
        request,
        registerEventListener,
      };
      (globalThis as Store)[FLOW_PORT] = port;
      resolve();
    });
  });
}

// 응답을 못 받은 요청과 쓰는 중인 줄이 없을 때까지 기다린다.
// 응답을 받은 쪽이 이어서 새 요청을 낼 수 있어 한 번 양보한 뒤 다시 본다.
export async function settled(): Promise<void> {
  for (;;) {
    while (pending.size > 0 || writes > 0) {
      await new Promise<void>((resolve) => (wake = resolve));
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (pending.size === 0 && writes === 0) return;
  }
}
