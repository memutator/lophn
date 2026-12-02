import { Worker } from "node:worker_threads";
import type { Clock, Logger, Result } from "../../../base/mod.ts";
import { err, internalError, ok } from "../../../base/mod.ts";
import {
  type AuthenticatedContext,
  authenticatedContextSchema,
  type RequestContext,
} from "../../../protocol/server/mod.ts";
import type {
  BlobFieldDefinition,
  BlobReadInput,
  PreparedBlob,
} from "../../../protocol/storage/mod.ts";
import {
  platformStatusReads,
  type StatusSource,
} from "../../diagnostics/mod.ts";
import { platformEntryUrl } from "../../install-and-update/mod.ts";
import { authorize } from "../../server/identity/mod.ts";
import type { MemoryHandler, ReadHandler } from "../../server/mod.ts";
import { finishBlobRead, planBlobRead } from "../../storage/blobs/mod.ts";
import {
  createReaderPool,
  type LedgerConnection,
  openConnection,
  type ReaderPool,
  readerModulesOf,
  type Writer,
} from "../../storage/ledger/mod.ts";
import type {
  WriterRequest,
  WriterResponse,
} from "../../storage/ledger/writer-message.ts";
import type { Assembled } from "./registration.ts";

export type CoreRuntime = {
  writer: Writer;
  confirmation(body: {
    action: "issue" | "close-window" | "clear" | "consume";
    request?: unknown;
    windowId?: string;
  }): Promise<Result<unknown>>;
  record(context: AuthenticatedContext): Promise<Result<void>>;
  notePrepared(prepared: PreparedBlob): Promise<Result<void>>;
  prunePrepared(): Promise<Result<void>>;
  readers: ReaderPool;
  // 격리됐다 다시 뜬 reader가 healthy가 된 뒤 부를 함수를 더한다(secret store의 sync).
  onReaderRespawn(hook: () => Promise<unknown>): void;
  // credential_ref의 현재 context. 폐기·만료·없는 자격은 err다. worker route 서빙이
  // 요청 자격을 다시 읽는 데 쓴다.
  current(credentialRef: string): Result<RequestContext>;
  reads: Map<string, ReadHandler>;
  memory: { handlers: Map<string, MemoryHandler> };
  close(): Promise<void>;
};

// writer Worker가 close에 답하는 기한. 부하로 기동이 느린 writer가 닫기 요청을 못 읽어도
// 기동 실패·종료가 멈추지 않게 한다.
const WRITER_CLOSE_MS = 15_000;

// 닫기 요청이 기한 안에 답하지 않으면 expire를 부른다. 답이 오면 부르지 않는다.
async function closeWithin(
  close: () => Promise<unknown>,
  ms: number,
  expire: () => void,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<"expired">((resolve) => {
    timer = setTimeout(() => resolve("expired"), ms);
  });
  try {
    const outcome = await Promise.race([close(), expired]);
    if (outcome === "expired") expire();
  } finally {
    clearTimeout(timer);
  }
}

// writer가 어디서 죽은 것으로 읽혔는지다. exit: Worker가 error 없이 끝남, error: Worker의 uncaught
// exception 또는 postMessage 실패, failed: Worker가 보낸 id 0 failed(연결 fault 포함).
export type WriterDeadCause = "exit" | "error" | "failed";

const WRITER_DEAD = {
  code: "unavailable" as const,
  message: "writer가 끝났다",
};

// lock과 schema step 다음이다. writer·reader Worker, event 배포, API read를 연다.
export async function openRuntime(input: {
  ledgerPath: string;
  clock: Clock;
  logger: Logger;
  seed: number;
  modules: readonly string[];
  assembled: Assembled;
  workerEnv?: NodeJS.ProcessEnv;
  source: StatusSource;
  // writer가 닫는 중이 아닌데 죽으면 한 번 부른다.
  onDead(cause: WriterDeadCause): void;
  // blob 읽기. field 등록과 바이트 관측은 core가 넣는다. 없으면 읽기는 unavailable이다.
  blob?: {
    fields: readonly BlobFieldDefinition[];
    read(
      hash: string,
      offset: number,
      length: number,
    ): Promise<Result<{ hash: string; sizeBytes: number; bytes: Uint8Array }>>;
  };
}): Promise<Result<CoreRuntime>> {
  const openedWriter = openProductWriter(
    input.ledgerPath,
    {
      modules: [...input.modules],
      // writer는 자기 system clock으로 커밋 시각을 따라간다.
      clock: "system",
      seed: input.seed,
    },
    input.onDead,
    input.workerEnv,
  );
  // 격리됐다 다시 뜬 reader는 알려진 secret 값을 모른다. secret store가 현재 값을 다시 넣는다.
  const respawnHooks: (() => Promise<unknown>)[] = [];
  const readers = await createReaderPool(
    input.ledgerPath,
    await readerModulesOf(input.modules),
    {
      logger: input.logger,
      ...(input.workerEnv === undefined ? {} : { env: input.workerEnv }),
      onRespawn: () => Promise.all(respawnHooks.map((hook) => hook())),
    },
  );
  if (!readers.ok) {
    await openedWriter.writer.close();
    return readers;
  }
  const status = platformStatusReads(input.source, input.clock);
  const reads = new Map<string, ReadHandler>([
    ["platform/status", status.status],
    ["platform/health", status.health],
    [
      "blobs/read",
      (ctx, body) => blobReadHandler(input.ledgerPath, input.blob, ctx, body),
    ],
    // reader Worker가 등록한 ledger read. 팀 read는 그 뒤에 같은 풀로 붙는다.
    ...["commands/result"].map((key): [string, ReadHandler] => [
      key,
      (ctx, body) =>
        readers.value.read(
          {
            resource: key.slice(0, key.indexOf("/")),
            method: key.slice(key.indexOf("/") + 1),
          },
          ctx,
          body,
        ),
    ]),
    ...input.assembled.reads.map((read): [string, ReadHandler] => [
      `${read.route.resource}/${read.route.method}`,
      (ctx, body) => readers.value.read(read.route, ctx, body),
    ]),
    // pool 밖에서 바로 여는 read(format read). ledger snapshot 없이 handler가
    // 자기 결과를 내놓고, dispatcher가 기다리므로 Promise Result도 받는다.
    ...input.assembled.apiReads.map((read): [string, ReadHandler] => [
      `${read.route.resource}/${read.route.method}`,
      (ctx, body) => Promise.resolve(read.handle(ctx, body)),
    ]),
  ]);
  // memory route handler 모음. wiring이 build 뒤 core.ts에서 채운다.
  const memory = { handlers: new Map<string, MemoryHandler>() };
  // 앱 release sweep이 매초 현재 credential을 읽는다. 읽을 때마다 connection을 열고 pragma를 맞추면 느린 VPS에서
  // main thread를 수 % 썼다. connection 하나를 열어 두고 다시 쓴다(문장마다 autocommit이라 snapshot을 쥐지 않는다).
  let credentials: LedgerConnection | undefined;
  const current = (ref: string): Result<RequestContext> => {
    if (credentials === undefined) {
      const opened = openConnection(input.ledgerPath);
      if (!opened.ok) return opened;
      credentials = opened.value;
    }
    const found = currentCredential(credentials, ref);
    // 읽지 못한 connection은 버리고 다음에 새로 연다.
    if (!found.ok && found.error.code === "unavailable") {
      credentials.close();
      credentials = undefined;
    }
    return found;
  };
  return ok({
    writer: openedWriter.writer,
    confirmation: openedWriter.confirmation,
    record: openedWriter.record,
    notePrepared: openedWriter.notePrepared,
    prunePrepared: openedWriter.prunePrepared,
    readers: readers.value,
    onReaderRespawn: (hook) => void respawnHooks.push(hook),
    current,
    reads,
    memory,
    async close() {
      credentials?.close();
      credentials = undefined;
      readers.value.close();
      await openedWriter.writer.close();
    },
  });
}

// openWriter는 path만 workerData에 넣는다. 팀 모듈은 core가 더한다.
function openProductWriter(
  path: string,
  extra: {
    modules: string[];
    clock: "system";
    seed: number;
  },
  onDead: (cause: WriterDeadCause) => void,
  env?: NodeJS.ProcessEnv,
): {
  writer: Writer;
  confirmation(body: {
    action: "issue" | "close-window" | "clear" | "consume";
    request?: unknown;
    windowId?: string;
  }): Promise<Result<unknown>>;
  record(context: AuthenticatedContext): Promise<Result<void>>;
  notePrepared(prepared: PreparedBlob): Promise<Result<void>>;
  prunePrepared(): Promise<Result<void>>;
} {
  const worker = new Worker(platformEntryUrl(import.meta.url, "writerWorker"), {
    workerData: { path, ...extra },
    env,
  });
  let nextId = 1;
  const pending = new Map<
    number,
    {
      resolve: (message: WriterResponse) => void;
    }
  >();
  let dead: Result<never> | undefined;
  // close가 시작되면 closed 답, 그 뒤의 exit, 기한 초과 terminate()는 죽음이 아니다.
  let closing = false;
  const fail = (cause: WriterDeadCause) => {
    if (dead !== undefined) return;
    dead = err(WRITER_DEAD);
    for (const waiting of pending.values()) {
      waiting.resolve({ id: 0, op: "failed", body: WRITER_DEAD });
    }
    pending.clear();
    if (!closing) onDead(cause);
  };
  worker.on("message", (message: WriterResponse) => {
    if (message.op === "failed" && message.id === 0) return fail("failed");
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    waiting.resolve(message);
    if (message.op === "closed") fail("exit");
  });
  worker.on("error", () => fail("error"));
  worker.on("exit", () => fail("exit"));
  const send = (request: WriterRequest): Promise<WriterResponse> => {
    if (dead !== undefined && !dead.ok) {
      return Promise.resolve({
        id: request.id,
        op: "failed",
        body: dead.error,
      });
    }
    return new Promise((resolve) => {
      pending.set(request.id, { resolve });
      try {
        worker.postMessage(request);
      } catch {
        pending.delete(request.id);
        fail("error");
        resolve({ id: request.id, op: "failed", body: WRITER_DEAD });
      }
    });
  };
  return {
    writer: {
      command(ctx, envelope) {
        return send({ id: nextId++, op: "command", ctx, envelope }).then(
          (message) => {
            if (message.op === "command") return message.body;
            if (message.op === "failed") return err(message.body);
            return err(internalError());
          },
        );
      },
      readResult(ctx, key) {
        return send({ id: nextId++, op: "read-result", ctx, key }).then(
          (message) => {
            if (message.op === "read-result") return message.body;
            if (message.op === "failed") return err(message.body);
            return err(internalError());
          },
        );
      },
      async close() {
        if (dead !== undefined) return;
        closing = true;
        // writer가 아직 module을 올리는 중이거나 멈춰 있어도 닫기가 영원히 기다리지 않는다.
        // SQLite commit은 원자적이라 기한이 지나면 Worker를 끝내고 죽은 것으로 친다.
        await closeWithin(
          () => send({ id: nextId++, op: "close" }),
          WRITER_CLOSE_MS,
          () => {
            worker.terminate();
            fail("exit");
          },
        );
      },
    },
    // main↔core 비공개 통로의 확인 등록을 writer 프로세스의 registry로 넘긴다.
    confirmation(body: {
      action: "issue" | "close-window" | "clear" | "consume";
      request?: unknown;
      windowId?: string;
    }) {
      return send({
        id: nextId++,
        op: "confirmation",
        ...body,
      } as unknown as WriterRequest).then((message) => {
        const reply = message as unknown as {
          op: string;
          body: Result<unknown>;
        };
        if (reply.op === "confirmation") return reply.body;
        if (message.op === "failed") return err(message.body);
        return err({
          code: "unavailable",
          message: "확인 등록을 전달하지 못했다",
        });
      });
    },
    notePrepared(prepared) {
      return send({
        id: nextId++,
        op: "blob-prepared",
        prepared,
      } as unknown as WriterRequest).then(blobNoted);
    },
    prunePrepared() {
      return send({
        id: nextId++,
        op: "blob-prune",
      } as unknown as WriterRequest).then(blobNoted);
    },

    record(context) {
      return send({
        id: nextId++,
        op: "record-credential",
        context,
      } as unknown as WriterRequest).then((message) => {
        if ((message.op as string) === "recorded") return ok(undefined);
        if (message.op === "failed") return err(message.body);
        return err({
          code: "unavailable",
          message: "credential 기록을 남기지 못했다",
        });
      });
    },
  };
}

function blobNoted(message: WriterResponse): Result<void> {
  if ((message.op as string) === "blob-noted") return ok(undefined);
  if (message.op === "failed") return err(message.body);
  return err({
    code: "unavailable",
    message: "준비 참조를 writer에 알리지 못했다",
  });
}

type BlobReadSource = {
  fields: readonly BlobFieldDefinition[];
  read(
    hash: string,
    offset: number,
    length: number,
  ): Promise<Result<{ hash: string; sizeBytes: number; bytes: Uint8Array }>>;
};

type BlobRefAuthorizer = (
  current: RequestContext,
  reference: { owner_kind: string; owner_key: string },
) => Result<void>;

// /blobs/read. 참조 행은 ledger snapshot에서, 바이트는 그 뒤 I/O worker에서 읽는다.
// scope는 시작과 바이트 반환 직전에 다시 검사한다.
export function blobReadHandler(
  ledgerPath: string,
  blob: BlobReadSource | undefined,
  ctx: RequestContext,
  body: unknown,
  // 참조 하나를 이 자격으로 읽을 수 있는지다. 기본은 일반 `blobs/read` operation이다.
  authorizeRef: BlobRefAuthorizer = (current, reference) =>
    authorize(current, "blobs/read", {
      owner_kind: reference.owner_kind,
      owner_key: reference.owner_key,
    }),
): Promise<Result<unknown>> {
  if (!blob) {
    return Promise.resolve(
      err({ code: "unavailable", message: "blob 읽기가 없다" }),
    );
  }
  const opened = openConnection(ledgerPath);
  if (!opened.ok) return Promise.resolve(opened);
  const judging = { fields: blob.fields, authorize: authorizeRef };
  // 참조 판정만 snapshot에서 하고 바로 닫는다. 바이트는 그 뒤에 읽는다.
  const plan = planBlobRead(
    opened.value.sql,
    judging,
    ctx,
    body as BlobReadInput,
  );
  opened.value.close();
  if (!plan.ok) return Promise.resolve(plan);
  if (plan.value.kind === "answer") {
    return Promise.resolve(ok(plan.value.result));
  }
  return finishBlobRead({ ...judging, bytes: blob }, ctx, plan.value);
}

function currentCredential(
  connection: LedgerConnection,
  credentialRef: string,
): Result<RequestContext> {
  try {
    const row = connection.sql.get(
      `select context, state from credentials where credential_ref = ?`,
      [credentialRef],
    );
    if (
      !row ||
      row["state"] !== "active" ||
      typeof row["context"] !== "string"
    ) {
      return err({ code: "unauthorized", message: "현재 credential이 없다" });
    }
    const context = authenticatedContextSchema.safeParse(
      JSON.parse(row["context"]),
    );
    if (!context.success || context.data.credential_ref !== credentialRef) {
      return err({ code: "unauthorized", message: "현재 credential이 없다" });
    }
    return ok(context.data);
  } catch {
    return err({
      code: "unavailable",
      message: "credential 기록을 읽지 못했다",
    });
  }
}
