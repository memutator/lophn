// The client side of a remote connection, shared by the phone app and the core's links to other computers. Metro reads this source
// for the phone, so it imports only protocol and base by relative path: no `node:`, React Native or zod.
import type { LophnError, RandomSource } from "../base/mod.ts";
import { type Id, idSchema } from "../protocol/base/ids.ts";
import { eventConditionSchema } from "../protocol/events/bus.ts";
import type { Requester } from "../protocol/machine/requester.ts";
import {
  connectRemote,
  type KeyPair,
  REMOTE_PATH,
  type RemoteClientChannel,
  type RemoteClientFrame,
  type RemotePeer,
  type RemotePhone,
  type RemoteServerFrame,
  type RemoteTransport,
  type RosterSnapshot,
  type RosterStatement,
  relayPhoneUrl,
  remoteKeyBytes,
  rosterJoinedSchema,
} from "../protocol/remote/client.ts";
import {
  rosterSnapshotSchema,
  rosterStatementSchema,
} from "../protocol/remote/roster.ts";

// Same shape as the desktop renderer's CoreSource (packages/shell/renderer/desktop/connection), so the phone runs the desktop's
// screen code on it.
export type ConnectionState = {
  state: "starting" | "ready" | "stale";
  confirmedAt: number | null;
};
export type CoreCall = {
  kind?: string;
  resource: string;
  method: string;
  body: unknown;
  // Who asked, for a computer's core to say to the other computer. A phone sends none.
  by?: Requester;
  // `command` is an app command sent for an agent or an app. `interactive` is terminal input so slow reads or file
  // carries on the screen lane never hold typing.
  lane?: "command" | "interactive";
  // Overrides CALL_DEADLINE_MS for this call.
  deadlineMs?: number;
};
export type CoreReply = {
  ok: boolean;
  value?: unknown;
  error?: { code: string; message: string };
  // Only on a failure of this link (not an answer from the core): whether the call frame left before it failed. A call
  // that left may have run there, one that did not has not.
  sent?: boolean;
};
export type CoreEventMessage =
  | { kind: "ready" }
  | { kind: "event"; event: unknown }
  | {
      kind: "closed";
      reason: "slow_consumer" | "credential_revoked" | "shutdown";
    };
export type WatchConditions = Extract<
  RemoteClientFrame,
  { type: "watch" }
>["conditions"];

export type CoreSource = {
  subscribe(listener: (state: ConnectionState) => void): () => void;
  current(): ConnectionState;
  call(input: CoreCall): Promise<CoreReply>;
  watch(conditions: WatchConditions): Promise<void>;
  onEvent(listener: (message: CoreEventMessage) => void): () => void;
};

// Calls one connection keeps open at once. The core serves a device's reads from a queue of 8 per caller and holds the
// rest back; a desktop window opening a workspace asks for more than that at once.
const IN_FLIGHT = 8;
// A call with no answer by then is given up with `unavailable` and frees its place, so one lost answer does not hold a
// place for good. Longer than the slowest route (opening a coding session waits up to 55 s) plus a full frame over a
// slow phone link.
const CALL_DEADLINE_MS = 120_000;
// Places of the `command` lane. Fewer than IN_FLIGHT: the receiving core runs these as app calls, not reads.
const COMMAND_IN_FLIGHT = 4;
// Places of the `interactive` lane (terminal input). Together with screen (8) + command (4) this stays within the
// receiving core's per-principal HTTP concurrency limit (16).
const INTERACTIVE_IN_FLIGHT = 4;

// Which way the open channel goes: straight to one of the computer's addresses, or through its relay.
export type ConnectionPath = "direct" | "relay";

export type Connection = CoreSource & {
  // Path of the open channel; null while not connected.
  path(): ConnectionPath | null;
  // Who must update when the last attempt met the computer but the protocol versions did not meet. Kept through later
  // attempts that do not reach it, so the person keeps seeing what to do; cleared when a channel opens.
  update(): Update | null;
  // App went to the background: stop retrying. The open socket is left to the OS.
  pause(): void;
  // App came back: connect now if not connected.
  resume(): void;
  close(): void;
};

// Where a computer listens and which one it is. `key` is the core's host key text (from the invite or the roster); `relay`
// is its legacy single relay and `relays` is its ordered relay list (hub relays first, fallback relay last). `machine` is
// the computer's id from its hello: once known, an answer from another machine (the same key on a copied data root) is
// refused before anything is sent to it.
export type Endpoint = {
  addresses: string[];
  port: number;
  key: string;
  relay?: string;
  relays?: string[];
  machine?: Id<"mch">;
};

// What a computer said about itself in its hello: its id, the name it goes by and, only from a connection that checked the
// saved id, the addresses, hub role and relays to dial next time.
export type Announced = RemotePeer["machine"];

export type Dial = (url: string) => Promise<RemoteTransport>;

export type RemoteDiagnostics = {
  now(): number;
  record(
    event: string,
    fields: Record<string, string | number | boolean | null | undefined>,
  ): void;
};

// This device as it meets a computer. `key` is its key pair, which the computer knows it by; `name` is what it calls itself
// in the hello, and the computer lists it by that name; `capabilities` are the `request` kinds it answers (none on a computer);
// `phone` is a phone's screen, sent in every hello; `signing_key` is a phone's Ed25519 custody public key.
export type Client = {
  key: KeyPair;
  dial: Dial;
  random: RandomSource;
  name: string;
  capabilities: string[];
  phone?: RemotePhone;
  signing_key?: string;
  diagnostics?: RemoteDiagnostics;
  // Let relays run alongside a slow direct attempt. Returns a way to cancel the scheduled start.
  scheduleRelay?: (start: () => void) => () => void;
};

type RequestFrame = Extract<RemoteServerFrame, { type: "request" }>;
type ResponseFrame = Extract<RemoteClientFrame, { type: "response" }>;

const BACKOFF_MIN_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
// How long a resumed channel has to answer the re-sent watch before it counts as dead.
const PROBE_MS = 3000;
const SESSION_ID = idSchema("ses");

// `address` is the direct address that opened; absent on the relay.
export type Opened = {
  channel: RemoteClientChannel;
  path: ConnectionPath;
  address?: string;
};

// Which side must update when the two remote protocol ranges do not meet: `client` is this app, `host` is lophn on the
// computer (named `name` in its hello). From the channel's `conflict` details.
export type Update = "client" | "host";
export type Outdated = { update: Update; name: string; lophn_version?: string };

function outdatedOf(error: LophnError): Outdated | undefined {
  const details = error.details;
  if (error.code !== "conflict" || details === undefined) return undefined;
  const { update, name, lophn_version } = details;
  return (update === "client" || update === "host") && typeof name === "string"
    ? {
        update,
        name,
        ...(typeof lophn_version === "string" && lophn_version.length > 0
          ? { lophn_version }
          : {}),
      }
    : undefined;
}

/** Ordered relay URLs: hub relays first, fallback relay last. */
export function orderedRelays(
  endpoint: Pick<Endpoint, "relay" | "relays">,
): string[] {
  const out: string[] = [];
  const add = (url: string | undefined) => {
    if (url && !out.includes(url)) out.push(url);
  };
  if (endpoint.relays !== undefined) {
    for (const url of endpoint.relays) add(url);
  }
  add(endpoint.relay);
  return out;
}

// Direct addresses start together. Relays start in order when direct fails or the client's head start expires.
// When all paths fail, keep the update notice from any path that reached the computer.
export async function openFirst(
  endpoint: Endpoint,
  client: Client,
  attempt?: number,
): Promise<Opened | Outdated | undefined> {
  const remoteStatic = remoteKeyBytes(endpoint.key);
  if (!remoteStatic) return undefined;
  const direct =
    endpoint.port > 0
      ? [...new Set(endpoint.addresses)].map((address) => ({
          url: `ws://${address.includes(":") ? `[${address}]` : address}:${endpoint.port}${REMOTE_PATH}`,
          address,
        }))
      : [];
  const relays = orderedRelays(endpoint);
  if (direct.length === 0 && relays.length === 0) return undefined;
  let outdated: Outdated | undefined;
  let finished = false;
  const handshaking = new Set<RemoteTransport>();
  const { diagnostics } = client;
  const open = async (url: string, path: ConnectionPath, candidate: number) => {
    const fields = { machine: endpoint.machine, attempt, path, candidate };
    const report = (
      phase: "socket" | "handshake",
      started: number | undefined,
      outcome: string,
    ) => {
      if (diagnostics === undefined || started === undefined) return;
      diagnostics.record("dial", {
        ...fields,
        phase,
        outcome,
        duration_ms: Math.round(diagnostics.now() - started),
      });
    };
    const dialStarted = diagnostics?.now();
    diagnostics?.record("dial_started", fields);
    const transport = await client.dial(url).catch(() => undefined);
    report("socket", dialStarted, transport ? "opened" : "failed");
    if (!transport) return undefined;
    if (finished) {
      transport.close();
      return undefined;
    }
    handshaking.add(transport);
    const handshakeStarted = diagnostics?.now();
    const channel = await connectRemote({
      transport,
      staticKey: client.key,
      remoteStatic,
      capabilities: client.capabilities,
      name: client.name,
      ...(client.phone === undefined ? {} : { phone: client.phone }),
      ...(client.signing_key === undefined
        ? {}
        : { signing_key: client.signing_key }),
      machine: endpoint.machine,
      random: client.random,
    });
    handshaking.delete(transport);
    report(
      "handshake",
      handshakeStarted,
      channel.ok ? "opened" : channel.error.code,
    );
    if (channel.ok) return channel.value;
    outdated ??= outdatedOf(channel.error);
    return undefined;
  };
  return new Promise((resolve) => {
    let directLeft = direct.length;
    let relayStarted = false;
    let relayDone = relays.length === 0;
    let cancelRelayStart: (() => void) | undefined;

    function finish(winner?: Opened) {
      if (finished) {
        winner?.channel.close();
        return;
      }
      if (!winner && (directLeft > 0 || !relayDone)) return;
      finished = true;
      cancelRelayStart?.();
      for (const transport of handshaking) transport.close();
      resolve(winner ?? outdated);
    }

    async function tryRelays() {
      for (const [index, relay] of relays.entries()) {
        if (finished) return;
        const channel = await open(
          relayPhoneUrl(relay, endpoint.key),
          "relay",
          index + 1,
        );
        if (channel) return finish({ channel, path: "relay" });
      }
      relayDone = true;
      finish();
    }

    function startRelay() {
      if (finished || relayDone || relayStarted) return;
      relayStarted = true;
      cancelRelayStart?.();
      cancelRelayStart = undefined;
      void tryRelays();
    }

    for (const [index, { url, address }] of direct.entries()) {
      void open(url, "direct", index + 1).then((channel) => {
        directLeft -= 1;
        if (channel) return finish({ channel, path: "direct", address });
        if (directLeft === 0) startRelay();
        finish();
      });
    }
    if (directLeft === 0) startRelay();
    else if (!relayDone) cancelRelayStart = client.scheduleRelay?.(startRelay);
  });
}

// The computer's own list, with the address this channel opened on kept first: the computer does not know every address
// it is reached at (an emulator's host alias, a forwarded port).
function reachable(announced: string[], opened: string | undefined) {
  return opened === undefined || announced.includes(opened)
    ? announced
    : [opened, ...announced].slice(0, 16);
}

// What the computer said when it let this device in: the device's id and the computer's own id and signing key. It comes
// over a channel Noise checked against the saved host key, so the signing key can be trusted as a root.
export type Joined = {
  device: string;
  computer: { id: string; signing_key: string };
};

export function createConnection(
  deps: Client & {
    endpoint: Endpoint;
    now: () => number;
    // Runs fn after ms; returns a cancel function.
    wait: (ms: number, fn: () => void) => () => void;
    // The computer cut this device off: its `closed` frame, or a refused `join`. `removal` is the removal statement the
    // refusal carried, for the caller to check against its own roots; nothing is trusted here.
    onRevoked: (removal?: RosterStatement) => void;
    // This device's own roster statements, sent as the first frame (`join`) of every channel. Without it no join goes out
    // and the channel is used as soon as it opens (only tests leave it out).
    join?: () => RosterStatement[];
    // The computer's roster: the `join` answer (with `joined`), the answer to `sendRoster`, and every `roster` it pushes.
    onRoster?: (roster: RosterSnapshot, joined?: Joined) => void;
    // Every channel that opens reports who answered, so the store can keep the computer's id, its current name and, when
    // the channel checked the saved id, its current addresses.
    onPeer?: (machine: Announced) => void;
    // The answer to the computer's `request` frame (the phone's location, later more); undefined when it comes too late.
    // `isActive` is false while paused. Without it every request is dropped: a computer answers no kind.
    answer?: (
      frame: RequestFrame,
      isActive: () => boolean,
    ) => Promise<ResponseFrame | undefined>;
  },
): Connection & {
  // Sends everything this device holds of the roster; the computer's answer goes to `onRoster`. Dropped when not connected.
  sendRoster(roster: RosterSnapshot): void;
  // Replaces the watched conditions and reports whether a wire `watch` frame was actually sent on the current channel.
  sendWatch(conditions: WatchConditions): boolean;
} {
  let state: ConnectionState = { state: "starting", confirmedAt: null };
  let channel: RemoteClientChannel | undefined;
  // The open channel's `join` has not been answered yet: nothing else goes out on it.
  let joining = false;
  let path: ConnectionPath | null = null;
  let update: Update | null = null;
  let connecting = false;
  let active = true;
  let stopped = false;
  let failures = 0;
  let cancelRetry: (() => void) | undefined;
  let cancelProbe: (() => void) | undefined;
  // The id this link talks to: the saved one, or the first one it meets. Held here so a computer that has no id saved yet
  // is also checked from its second connection on, without waiting for the store to write the entry.
  let machine = deps.endpoint.machine;
  // The direct addresses and ordered relays the next attempt dials. Replaced by the computer's hello only on a channel
  // that checked the id above, so another machine behind the same key cannot point this device elsewhere.
  let addresses = deps.endpoint.addresses;
  let relays = deps.endpoint.relays;
  let relay = deps.endpoint.relay;
  const { diagnostics } = deps;
  let offlineSince = diagnostics?.now();
  let attempt = 0;
  let attemptStarted: number | undefined;
  let joinStarted: number | undefined;
  let watchStarted: number | undefined;
  let probeStarted: number | undefined;
  const record = (
    event: string,
    fields: Parameters<RemoteDiagnostics["record"]>[1] = {},
  ) => diagnostics?.record(event, { machine, path, attempt, ...fields });
  const elapsed = (start: number | undefined) =>
    start === undefined || diagnostics === undefined
      ? undefined
      : Math.round(diagnostics.now() - start);
  // Last conditions the screen asked for. Sent again on every new channel; `[]` still gets a `ready` back.
  let watching: WatchConditions = [];
  let nextId = 0;
  const pending = new Map<string, (reply: CoreReply) => void>();
  // Ids of the `roster` frames sent and not answered yet.
  const rosters = new Set<string>();
  // Calls past a lane's places wait in its queue for an answer to free a place.
  type QueuedCall = {
    input: CoreCall;
    queuedAt?: number;
    resolve: (reply: CoreReply) => void;
  };
  type Lane = {
    limit: number;
    open: number;
    queued: QueuedCall[];
  };
  const screen: Lane = { limit: IN_FLIGHT, open: 0, queued: [] };
  const command: Lane = { limit: COMMAND_IN_FLIGHT, open: 0, queued: [] };
  const interactive: Lane = {
    limit: INTERACTIVE_IN_FLIGHT,
    open: 0,
    queued: [],
  };
  const laneOf = (input: CoreCall) =>
    input.lane === "command"
      ? command
      : input.lane === "interactive" ||
          (input.resource === "terminals" && input.method === "input")
        ? interactive
        : screen;
  const laneById = new Map<string, Lane>();
  const stateListeners = new Set<(state: ConnectionState) => void>();
  const eventListeners = new Set<(message: CoreEventMessage) => void>();

  function setState(next: ConnectionState) {
    state = next;
    for (const listener of stateListeners) listener(next);
  }

  function emit(message: CoreEventMessage) {
    for (const listener of eventListeners) listener(message);
  }

  function retry() {
    if (!active || stopped || cancelRetry) return;
    const delay = Math.min(BACKOFF_MIN_MS * 2 ** failures, BACKOFF_MAX_MS);
    failures += 1;
    const scheduled = diagnostics?.now();
    record("retry_scheduled", { delay_ms: delay });
    cancelRetry = deps.wait(delay, () => {
      cancelRetry = undefined;
      record("retry_fired", {
        delay_ms: delay,
        duration_ms: elapsed(scheduled),
      });
      void connect("retry");
    });
  }

  async function connect(
    trigger: "initial" | "retry" | "resume" | "probe_timeout",
  ) {
    if (connecting || channel || !active || stopped) return;
    connecting = true;
    attempt += 1;
    attemptStarted = diagnostics?.now();
    record("connect_started", { trigger });
    const checked = machine !== undefined;
    const opened = await openFirst(
      {
        ...deps.endpoint,
        machine,
        addresses,
        relay,
        relays,
      },
      deps,
      attempt,
    );
    connecting = false;
    if (!opened || !("channel" in opened)) {
      if (opened) {
        update = opened.update;
        if (opened.lophn_version !== undefined && machine !== undefined) {
          deps.onPeer?.({
            id: machine,
            name: opened.name,
            lophn_version: opened.lophn_version,
          });
        }
      }
      record("connect_failed", {
        duration_ms: elapsed(attemptStarted),
        outcome: opened ? "protocol_version" : "unreachable",
      });
      setState({ state: "stale", confirmedAt: state.confirmedAt });
      return retry();
    }
    if (stopped) return opened.channel.close();
    update = null;
    const {
      addresses: announced,
      relays: announcedRelays,
      hub,
      ...peer
    } = opened.channel.peer.machine;
    machine = peer.id;
    if (checked) {
      if (announced !== undefined) {
        addresses = reachable(announced, opened.address);
      }
      if (announcedRelays !== undefined) {
        relays = [...new Set(announcedRelays)];
        relay = relays[0];
      }
      deps.onPeer?.({
        ...peer,
        ...(announced === undefined ? {} : { addresses }),
        ...(hub === undefined ? {} : { hub }),
        ...(announcedRelays === undefined ? {} : { relays }),
      });
    } else {
      deps.onPeer?.(peer);
    }
    channel = opened.channel;
    path = opened.path;
    record("channel_opened");
    channel.onClose((details) => {
      if (channel !== opened.channel) return;
      record("channel_closed", {
        cause: details.cause,
        close_code: details.cause === "socket" ? details.code : undefined,
      });
      lose();
      retry();
    });
    if (channel !== opened.channel) return;
    channel.onFrame(received);
    if (deps.join) {
      joining = true;
      const preparing = diagnostics?.now();
      const statements = deps.join();
      const prepareMs = elapsed(preparing);
      joinStarted = diagnostics?.now();
      const sent = channel.send({ type: "join", id: "join", statements });
      record("join_sent", {
        prepare_ms: prepareMs,
        outcome: sent.ok ? "sent" : sent.error.code,
      });
    } else {
      watchForReady(channel);
    }
  }

  function watchForReady(current: RemoteClientChannel) {
    watchStarted = diagnostics?.now();
    const sent = current.send({ type: "watch", conditions: watching });
    record("watch_sent", { outcome: sent.ok ? "sent" : sent.error.code });
  }

  function joined(frame: Extract<RemoteServerFrame, { type: "result" }>) {
    const current = channel;
    if (!current) return;
    if (!frame.ok) {
      record("join_failed", {
        code: frame.error.code,
        duration_ms: elapsed(joinStarted),
      });
      if (frame.error.code === "unauthorized") {
        stopped = true;
        const removal = rosterStatementSchema.safeParse(
          frame.error.details?.removal,
        );
        deps.onRevoked(removal.success ? removal.data : undefined);
      }
      // Anything else is tried again on a new channel.
      current.close();
      return;
    }
    const value = rosterJoinedSchema.safeParse(frame.value);
    if (!value.success) {
      record("join_failed", {
        code: "invalid_input",
        duration_ms: elapsed(joinStarted),
      });
      return current.close();
    }
    joining = false;
    const { roster, ...rest } = value.data;
    record("joined", {
      device: rest.device,
      duration_ms: elapsed(joinStarted),
    });
    const applying = diagnostics?.now();
    deps.onRoster?.(roster, rest);
    record("roster_applied", { duration_ms: elapsed(applying) });
    watchForReady(current);
  }

  function lose() {
    offlineSince ??= diagnostics?.now();
    const lastPath = path;
    channel = undefined;
    joining = false;
    watchStarted = undefined;
    rosters.clear();
    path = null;
    cancelProbe?.();
    cancelProbe = undefined;
    probeStarted = undefined;
    for (const [id, resolve] of pending) {
      pending.delete(id);
      laneById.delete(id);
      resolve({
        ok: false,
        error: { code: "unavailable", message: "connection closed" },
        sent: true,
      });
    }
    screen.open = 0;
    command.open = 0;
    interactive.open = 0;
    for (const { input, queuedAt, resolve } of [
      ...screen.queued.splice(0),
      ...command.queued.splice(0),
      ...interactive.queued.splice(0),
    ]) {
      if (queuedAt !== undefined) {
        record("snapshot", {
          session: snapshotSession(input),
          path: lastPath,
          outcome: "disconnected_in_queue",
          queue_ms: elapsed(queuedAt),
        });
      }
      resolve({
        ok: false,
        error: { code: "unavailable", message: "connection closed" },
        sent: false,
      });
    }
    if (!stopped) setState({ state: "stale", confirmedAt: state.confirmedAt });
  }

  // After the background the socket may have died without a close event. The core answers a watch with `ready`;
  // if that does not come in time, drop the channel and connect again now instead of waiting for a backoff.
  function probe(current: RemoteClientChannel) {
    if (joining) return;
    probeStarted = diagnostics?.now();
    const sent = current.send({ type: "watch", conditions: watching });
    record("resume_probe_started", {
      timeout_ms: PROBE_MS,
      outcome: sent.ok ? "sent" : sent.error.code,
    });
    cancelProbe = deps.wait(PROBE_MS, () => {
      cancelProbe = undefined;
      if (channel !== current) return;
      record("resume_probe_timed_out", {
        timeout_ms: PROBE_MS,
        duration_ms: elapsed(probeStarted),
      });
      lose();
      current.close();
      void connect("probe_timeout");
    });
  }

  function send(input: CoreCall, queuedAt?: number): Promise<CoreReply> {
    let id = `c${++nextId}`;
    if (queuedAt !== undefined) {
      const bytes = new Uint8Array(16);
      deps.random.fill(bytes);
      id = `snap-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    }
    const sentAt = queuedAt === undefined ? undefined : diagnostics?.now();
    const session = queuedAt === undefined ? undefined : snapshotSession(input);
    const callPath = path;
    const report = (reply: CoreReply, outcome: string): CoreReply => {
      if (queuedAt !== undefined && sentAt !== undefined) {
        record("snapshot", {
          request_id: id,
          session,
          path: callPath,
          outcome,
          code: reply.error?.code,
          queue_ms: Math.round(sentAt - queuedAt),
          request_ms: elapsed(sentAt),
        });
      }
      return reply;
    };
    if (!channel || joining) {
      return Promise.resolve(
        report(
          {
            ok: false,
            error: { code: "unavailable", message: "not connected" },
            sent: false,
          },
          "not_connected",
        ),
      );
    }
    if (queuedAt !== undefined && sentAt !== undefined) {
      record("snapshot_sending", {
        request_id: id,
        session,
        queue_ms: Math.round(sentAt - queuedAt),
      });
    }
    const sent = channel.send({
      type: "call",
      id,
      resource: input.resource,
      method: input.method,
      body: input.body,
      ...(input.by === undefined ? {} : { by: input.by }),
    });
    if (!sent.ok) {
      return Promise.resolve(
        report({ ok: false, error: sent.error, sent: false }, "send_failed"),
      );
    }
    const lane = laneOf(input);
    lane.open += 1;
    laneById.set(id, lane);
    return new Promise((resolve) => {
      let timedOut = false;
      const cancel = deps.wait(input.deadlineMs ?? CALL_DEADLINE_MS, () => {
        timedOut = true;
        answered(id, {
          ok: false,
          error: { code: "unavailable", message: "no answer in time" },
          sent: true,
        });
      });
      pending.set(id, (reply) => {
        cancel();
        resolve(
          report(
            reply,
            timedOut
              ? "timeout"
              : reply.sent
                ? "disconnected"
                : reply.ok
                  ? "ok"
                  : "error",
          ),
        );
      });
    });
  }

  // Settles a call that is still open and lets the next queued call take its place.
  function answered(id: string, reply: CoreReply) {
    const resolve = pending.get(id);
    if (!resolve) return;
    pending.delete(id);
    const lane = laneById.get(id)!;
    laneById.delete(id);
    lane.open -= 1;
    resolve(reply);
    const next = lane.queued.shift();
    if (next) void send(next.input, next.queuedAt).then(next.resolve);
  }

  function received(frame: RemoteServerFrame) {
    if (frame.type === "result" && frame.id === "join" && joining) {
      joined(frame);
    } else if (frame.type === "result" && rosters.delete(frame.id)) {
      const roster = frame.ok
        ? rosterSnapshotSchema.safeParse(frame.value)
        : undefined;
      if (roster?.success) deps.onRoster?.(roster.data);
    } else if (frame.type === "roster") {
      deps.onRoster?.(frame.roster);
    } else if (frame.type === "result") {
      answered(
        frame.id,
        frame.ok
          ? { ok: true, value: frame.value }
          : { ok: false, error: frame.error },
      );
    } else if (frame.type === "ready") {
      if (offlineSince !== undefined) {
        record("ready", {
          attempt_ms: elapsed(attemptStarted),
          offline_ms: elapsed(offlineSince),
          watch_ms: elapsed(watchStarted),
        });
        offlineSince = undefined;
        watchStarted = undefined;
      }
      if (probeStarted !== undefined) {
        record("resume_probe_ready", { duration_ms: elapsed(probeStarted) });
        probeStarted = undefined;
      }
      cancelProbe?.();
      cancelProbe = undefined;
      failures = 0;
      setState({ state: "ready", confirmedAt: deps.now() });
      emit({ kind: "ready" });
    } else if (frame.type === "request") {
      if (!deps.answer) return;
      const from = channel;
      void deps
        .answer(frame, () => active)
        .then((response) => {
          if (response && channel === from) from?.send(response);
        });
    } else if (frame.type === "event") {
      emit({ kind: "event", event: frame.event });
    } else if (frame.type === "closed") {
      record("peer_closed", { reason: frame.reason });
      if (frame.reason === "credential_revoked") {
        stopped = true;
        deps.onRevoked();
      }
      emit({ kind: "closed", reason: frame.reason });
    }
  }

  function sendWatch(conditions: WatchConditions): boolean {
    // The core closes the channel on a condition it cannot parse (a session id that is not one), and every new channel
    // sends the last watch again, so one bad condition kept the device offline for good. It is left out instead.
    watching = conditions.filter(
      (one) => eventConditionSchema.safeParse(one).success,
    );
    if (joining || !channel) return false;
    return channel.send({ type: "watch", conditions: watching }).ok;
  }

  void connect("initial");

  return {
    subscribe(listener) {
      stateListeners.add(listener);
      return () => stateListeners.delete(listener);
    },
    current: () => state,
    path: () => path,
    update: () => update,
    call(input) {
      const lane = laneOf(input);
      const queuedAt =
        input.resource === "acp" && input.method === "snapshot"
          ? diagnostics?.now()
          : undefined;
      if (lane.open < lane.limit) return send(input, queuedAt);
      return new Promise((resolve) =>
        lane.queued.push({ input, queuedAt, resolve }),
      );
    },
    sendWatch,
    watch(conditions) {
      sendWatch(conditions);
      return Promise.resolve();
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },
    pause() {
      active = false;
      cancelRetry?.();
      cancelRetry = undefined;
    },
    resume() {
      active = true;
      failures = 0;
      record("resume", {
        connecting,
        joining,
        retry_pending: cancelRetry !== undefined,
      });
      cancelRetry?.();
      cancelRetry = undefined;
      if (channel && !cancelProbe) probe(channel);
      else void connect("resume");
    },
    sendRoster(roster) {
      if (!channel || joining) return;
      const id = `r${++nextId}`;
      if (channel.send({ type: "roster", id, roster }).ok) rosters.add(id);
    },
    close() {
      stopped = true;
      cancelRetry?.();
      cancelRetry = undefined;
      channel?.close();
    },
  };
}

function snapshotSession(input: CoreCall): string | undefined {
  const parsed = SESSION_ID.safeParse(
    (input.body as { session?: unknown } | null)?.session,
  );
  return parsed.success ? parsed.data : undefined;
}
