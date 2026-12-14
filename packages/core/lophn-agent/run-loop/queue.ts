import type { Id } from "../../../protocol/base/ids.ts";
import type { ContentBlock } from "../../../protocol/lophn-agent/content-block.ts";
import type { RoutedInput } from "../../router/ports.ts";

// session마다 하나인 메모리 queue다. 꺼졌다 켜지면 core가 아직 turn이 가져가지 않은 입력을 ledger에서 다시 넣는다. 입력 하나가 turn
// 하나이므로 turn이 돌면 다음 turn까지 쌓아 둔다.
// 순서: 보류가 풀릴 때 줄에 있던 입력이 먼저, 그다음 사람 메시지, 그다음 나머지. 같은 갈래 안에서는 들어온 순서다.
// 보류된 session(`hold`, 사람이 Esc로 멈췄다)은 입력을 쌓기만 하고 다음 turn을 열 입력을 내주지 않는다.

type Session = Id<"ses">;
// `front`: 보류가 풀릴 때 줄에 있던 입력. 보류를 푼 사람 메시지보다 앞에 간다.
type Entry = { order: number; input: RoutedInput; front?: true };

export type Queue = {
  // StartTurn commit과 driver의 입력 인계 사이에도 이 turn에 steer를 붙인다.
  started(session: Session, turn: string, message: Id<"msg">): void;
  currentTurn(session: Session): string | undefined;
  // 실제로 steering 목록에 들어갔으면 true다. MessageReceived도 이 결과를 쓴다.
  put(session: Session, input: RoutedInput): boolean;
  // 꺼내지 않고 맨 앞 입력을 본다.
  next(session: Session): RoutedInput | undefined;
  // 맨 앞 입력을 꺼낸다. message가 있으면 머리가 아니라 그 message의 입력을 꺼낸다(없으면 undefined).
  take(session: Session, message?: Id<"msg">): RoutedInput | undefined;
  // 도는 turn의 다음 model 요청 앞에 붙일 steer 입력. 반영한 만큼 `settleSteering`으로 비운다.
  pendingSteering(session: Session): readonly RoutedInput[];
  settleSteering(session: Session, count: number): void;
  // 종료 commit의 큐 순서를 반영한다. driver가 풀기 전까지 running은 유지한다.
  carrySteering(
    session: Session,
    turn: string,
    messages: readonly string[],
  ): void;
  // turn이 도는 중인지. turn을 시작할 때 true, 끝나면 false로 둔다.
  setRunning(session: Session, running: boolean): void;
  isRunning(session: Session): boolean;
  // 도는 turn이 하나라도 있는지. idle-exit가 도는 turn이 있는 core를 끝내지 않게 본다.
  anyRunning(): boolean;
  // child가 사라졌다. 도는 표시를 모두 푼다.
  endAll(): void;
  // queue의 사람 메시지 하나를 지금 도는 turn의 steer로 올린다. 가져간 것이거나 도는 turn이 없으면 false다.
  steerNow(session: Session, message: string): boolean;
  // queue에서 메시지 하나를 뺀다. 이미 가져갔으면 false다.
  remove(session: Session, message: string): boolean;
  // 아직 가져가지 않은 입력 하나. 없으면 undefined다.
  find(session: Session, message: string): RoutedInput | undefined;
  // 줄에 선 입력을 가져갈 순서대로 준다(화면의 대기열).
  list(session: Session): readonly RoutedInput[];
  // 아직 가져가지 않은 입력 하나를 줄 맨 앞으로 올린다(지금 보내기). 없으면 false다.
  front(session: Session, message: string): boolean;
  // 아직 가져가지 않은 그 call의 입력을 뺀다(그 call이 닫혔다). 이미 가져갔으면 false다.
  withdrawCall(session: Session, call: string): boolean;
  // 아직 가져가지 않은 사람 메시지의 본문이나 순서를 바꾼다. 없으면 false다. 사람 메시지끼리만
  // 순서를 맞바꾸므로 사람 메시지가 먼저라는 규칙은 그대로다.
  edit(session: Session, message: string, body: ContentBlock[]): boolean;
  move(session: Session, message: string, direction: "up" | "down"): boolean;
  // 줄에 선(아직 가져가지 않은) 입력 수. 도는 turn의 steering은 세지 않는다.
  count(session: Session): number;
  // 입력이 기다리는 session을 먼저 시작할 순서대로 준다. 보류된 session은 빠진다.
  waiting(): readonly Session[];
  // 자동 전달 보류(`SessionHoldChanged`의 사본). 보류된 session은 `next`가 비고 `waiting`에서 빠진다.
  hold(session: Session, held: boolean): void;
  isHeld(session: Session): boolean;
  // archive나 지움에서 입력과 steering을 비운다.
  clear(session: Session): void;
};

// 도는 turn이 없을 때의 steer는 일반 사람 메시지와 같아 turn 시작 입력이 된다.
function asNextTurn(input: RoutedInput): RoutedInput {
  return input.delivery === "steer"
    ? { ...input, delivery: "next_turn" }
    : input;
}

const rank = (entry: Entry) =>
  entry.front === true ? 0 : entry.input.kind === "message" ? 1 : 2;

function head(entries: readonly Entry[]): Entry | undefined {
  let found: Entry | undefined;
  for (const entry of entries) {
    if (
      found === undefined ||
      rank(entry) < rank(found) ||
      (rank(entry) === rank(found) && entry.order < found.order)
    )
      found = entry;
  }
  return found;
}

// `changed`는 줄에 선 입력이 바뀔 때마다(넣기, 가져가기, 빼기, 비우기) 그 session으로 부른다. 줄의 수를 보이는 쪽이 늦지 않게 한다.
export function createQueue(options?: {
  changed?: (session: Session) => void;
}): Queue {
  const queued = new Map<Session, Entry[]>();
  const steering = new Map<Session, RoutedInput[]>();
  // 인증을 기다리는 동안에도 writer가 소비한 입력은 다시 고르지 않는다.
  const committed = new Map<Session, { turn: string; first?: RoutedInput }>();
  const running = new Set<Session>();
  const held = new Set<Session>();
  let counter = 0;
  const changed = options?.changed ?? (() => {});

  const queue: Queue = {
    started(session, turn, message) {
      if (committed.has(session)) return;
      const first = this.find(session, message);
      if (!first) return;
      committed.set(session, { turn, first });
      this.remove(session, message);
    },
    currentTurn(session) {
      return committed.get(session)?.turn;
    },
    put(session, input) {
      if (input.delivery === "steer" && this.isRunning(session)) {
        steering.set(session, [...(steering.get(session) ?? []), input]);
        return true;
      }
      counter += 1;
      queued.set(session, [
        ...(queued.get(session) ?? []),
        {
          order: counter,
          input: asNextTurn(input),
        },
      ]);
      changed(session);
      return false;
    },
    next(session) {
      if (held.has(session)) return undefined;
      return head(queued.get(session) ?? [])?.input;
    },
    hold(session, value) {
      if (value === held.has(session)) return;
      if (value) {
        held.add(session);
        changed(session);
        return;
      }
      held.delete(session);
      // 보류된 동안 줄에 선 입력은 보류를 푼 사람 메시지보다 먼저 간다.
      const entries = queued.get(session);
      if (entries !== undefined) {
        queued.set(
          session,
          entries.map((entry) =>
            entry.input.kind === "message" ? entry : { ...entry, front: true },
          ),
        );
      }
      changed(session);
    },
    isHeld(session) {
      return held.has(session);
    },
    take(session, message) {
      const active = committed.get(session);
      if (active) {
        if (message === undefined || active.first?.message !== message)
          return undefined;
        const first = active.first;
        delete active.first;
        return first;
      }
      const entries = queued.get(session) ?? [];
      const first =
        message === undefined
          ? head(entries)
          : entries.find((entry) => entry.input.message === message);
      if (first === undefined) return undefined;
      const rest = entries.filter((entry) => entry !== first);
      if (rest.length === 0) queued.delete(session);
      else queued.set(session, rest);
      changed(session);
      return first.input;
    },
    steerNow(session, message) {
      if (!this.isRunning(session)) return false;
      const entries = queued.get(session) ?? [];
      const found = entries.find((entry) => entry.input.message === message);
      if (found === undefined || found.input.kind !== "message") return false;
      this.remove(session, message);
      steering.set(session, [
        ...(steering.get(session) ?? []),
        { ...found.input, delivery: "steer" },
      ]);
      return true;
    },
    withdrawCall(session, call) {
      const entries = queued.get(session) ?? [];
      const rest = entries.filter(
        (entry) => !(entry.input.kind === "call" && entry.input.call === call),
      );
      if (rest.length === entries.length) return false;
      if (rest.length === 0) queued.delete(session);
      else queued.set(session, rest);
      changed(session);
      return true;
    },
    list(session) {
      return [...(queued.get(session) ?? [])]
        .sort((a, b) => rank(a) - rank(b) || a.order - b.order)
        .map((entry) => entry.input);
    },
    find(session, message) {
      return (queued.get(session) ?? []).find(
        (entry) => entry.input.message === message,
      )?.input;
    },
    front(session, message) {
      const entries = queued.get(session) ?? [];
      if (!entries.some((entry) => entry.input.message === message)) {
        return false;
      }
      // 이미 앞에 선 입력보다도 앞이다.
      const first = Math.min(...entries.map((entry) => entry.order)) - 1;
      queued.set(
        session,
        entries.map((entry) =>
          entry.input.message === message
            ? { ...entry, order: first, front: true }
            : entry,
        ),
      );
      changed(session);
      return true;
    },
    remove(session, message) {
      const entries = queued.get(session) ?? [];
      const rest = entries.filter((entry) => entry.input.message !== message);
      if (rest.length === entries.length) return false;
      if (rest.length === 0) queued.delete(session);
      else queued.set(session, rest);
      changed(session);
      return true;
    },
    edit(session, message, body) {
      const entries = queued.get(session) ?? [];
      const found = entries.find((entry) => entry.input.message === message);
      if (found === undefined || found.input.kind !== "message") return false;
      queued.set(
        session,
        entries.map((entry) =>
          entry === found
            ? { ...entry, input: { ...entry.input, body } }
            : entry,
        ),
      );
      return true;
    },
    move(session, message, direction) {
      const entries = queued.get(session) ?? [];
      const humans = entries
        .filter((entry) => entry.input.kind === "message")
        .sort((a, b) => a.order - b.order);
      const index = humans.findIndex(
        (entry) => entry.input.message === message,
      );
      if (index < 0) return false;
      const target = index + (direction === "up" ? -1 : 1);
      if (target < 0 || target >= humans.length) return true;
      const a = humans[index];
      const b = humans[target];
      const [aOrder, bOrder] = [a.order, b.order];
      queued.set(
        session,
        entries.map((entry) =>
          entry === a
            ? { ...entry, order: bOrder }
            : entry === b
              ? { ...entry, order: aOrder }
              : entry,
        ),
      );
      return true;
    },
    pendingSteering(session) {
      return steering.get(session) ?? [];
    },
    settleSteering(session, count) {
      const rest = (steering.get(session) ?? []).slice(count);
      if (rest.length === 0) steering.delete(session);
      else steering.set(session, rest);
    },
    carrySteering(session, turn, messages) {
      if (this.currentTurn(session) !== turn) return;
      committed.delete(session);
      const left = steering.get(session);
      if (!left) return;
      steering.delete(session);
      const positions = new Map(messages.map((id, index) => [id, index]));
      const entries = [...(queued.get(session) ?? [])];
      for (const input of left) {
        // model 기록 뒤 settled를 받기 전에 중단된 입력은 이미 소비됐다.
        if (input.message !== null && positions.has(input.message))
          entries.push({ order: ++counter, input: asNextTurn(input) });
      }
      // commit 뒤 먼저 도착한 입력은 snapshot 뒤에 남긴다. 다른 session의 순번은 건드리지 않는다.
      const slots = entries.map((entry) => entry.order).sort((a, b) => a - b);
      const position = (entry: Entry) =>
        positions.get(entry.input.message ?? "") ?? messages.length;
      entries.sort((a, b) => position(a) - position(b) || a.order - b.order);
      queued.set(
        session,
        entries.map((entry, i) => ({ ...entry, order: slots[i]! })),
      );
      changed(session);
    },
    setRunning(session, value) {
      if (value) {
        running.add(session);
        return;
      }
      running.delete(session);
      if (committed.has(session)) return;
      // ledger의 이월을 받지 않는 harness 큐에는 종료 시점에 남은 입력만 있다.
      const left = steering.get(session);
      if (left) {
        steering.delete(session);
        for (const input of left) this.put(session, input);
      }
    },
    isRunning(session) {
      return committed.has(session) || running.has(session);
    },
    anyRunning() {
      return committed.size > 0 || running.size > 0;
    },
    endAll() {
      const sessions = new Set([...running, ...committed.keys()]);
      committed.clear();
      for (const session of sessions) this.setRunning(session, false);
    },
    count(session) {
      return queued.get(session)?.length ?? 0;
    },
    waiting() {
      const heads: { session: Session; entry: Entry }[] = [];
      for (const [session, entries] of queued) {
        if (held.has(session)) continue;
        const first = head(entries);
        if (first !== undefined) heads.push({ session, entry: first });
      }
      return heads
        .sort((a, b) => {
          const first = rank(a.entry) - rank(b.entry);
          return first !== 0 ? first : a.entry.order - b.entry.order;
        })
        .map((item) => item.session);
    },
    clear(session) {
      const had = queued.has(session);
      queued.delete(session);
      committed.delete(session);
      steering.delete(session);
      running.delete(session);
      if (had) changed(session);
    },
  };
  return queue;
}
