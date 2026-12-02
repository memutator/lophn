import {
  type Clock,
  err,
  type Logger,
  ok,
  type RandomSource,
  type Result,
} from "../../../base/mod.ts";
import { createHash } from "node:crypto";
import {
  type AuthenticatedContext,
  authenticatedContextSchema,
  type CredentialConditions,
  type CredentialScope,
  credentialScopeSchema,
} from "../../../protocol/server/mod.ts";
import { idSchema, parseActor } from "../../../protocol/base/mod.ts";
import {
  authorize,
  conditionsMatch,
  type CredentialTarget,
  intersectScope,
  operationCeiling,
  type OperationPolicy,
  scopeWithin,
} from "./model.ts";

export type CredentialIssue = {
  // user·machine은 종류 문자열이고 나머지는 kind:id Actor다. agent runtime 경계만 agent credential을,
  // app supervisor만 app credential을 발급한다.
  actor: "user" | "machine" | `agent:${string}` | `app:${string}`;
  principal: string;
  scope: CredentialScope;
  conditions: CredentialConditions;
  expires_at?: string;
};

type CurrentCredential = {
  scope: CredentialScope;
  conditions: CredentialConditions;
};

type CredentialRegistryOptions = {
  epoch: string;
  random: RandomSource;
  clock: Clock;
  operations: readonly OperationPolicy[];
  // 발급 때 한 번. 실패는 발급 거절(unauthorized)이다.
  current?: (ctx: AuthenticatedContext) => Result<CurrentCredential>;
  // 매 사용. 실패는 그 사용만 거절하고 발급은 막지 않는다.
  live?: (ctx: AuthenticatedContext) => Result<CurrentCredential>;
  logger?: Logger;
};

type CredentialRecord = {
  digest: Uint8Array;
  digestHex: string;
  epoch: string;
  context: AuthenticatedContext;
  state: "active" | "revoked" | "ended";
};

function unauthorized(): Result<never> {
  return err({ code: "unauthorized", message: "credential unavailable" });
}

function invalid(): Result<never> {
  return err({
    code: "invalid_input",
    message: "invalid credential scope or kind",
  });
}

function devicePrincipal(principal: string): boolean {
  return (
    principal.startsWith("device:") &&
    idSchema("dev").safeParse(principal.slice("device:".length)).success
  );
}

// app 발급은 actor 문자열의 kind가 app이다. app:<id> actor가 아니다.
function actorKind(actor: string): string | undefined {
  return parseActor(actor)?.kind;
}

// 발급과 인증 모두 동기 node:crypto sha256을 쓴다(요청마다 WebCrypto async + hex 파싱을 피한다).
function digestOf(token: string): { bytes: Uint8Array; hex: string } {
  const buf = createHash("sha256").update(token).digest();
  return { bytes: new Uint8Array(buf), hex: buf.toString("hex") };
}

function constantTimeDigestEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== 32 || right.length !== 32) return false;
  let difference = 0;
  for (let i = 0; i < 32; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

function randomValue(random: RandomSource): string {
  const bytes = new Uint8Array(32);
  random.fill(bytes);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

export class CredentialRegistry {
  #records = new Map<string, CredentialRecord>();
  // 활성 credential의 SHA-256 hex index다. 원문 token이 아닌 해시로 찾고 찾은 뒤 32바이트 상수 시간 비교를 거친다.
  #byDigest = new Map<string, CredentialRecord>();
  #options: CredentialRegistryOptions;

  constructor(options: CredentialRegistryOptions) {
    if (!options.epoch) throw new TypeError("core epoch required");
    this.#options = {
      ...options,
      operations: structuredClone(options.operations),
    };
  }

  issue(
    input: CredentialIssue,
  ): Result<{ token: string; credential_ref: string }> {
    try {
      const parsedScope = credentialScopeSchema.safeParse({
        operations: input.scope.operations,
        targets: input.scope.targets,
      });
      const kind = actorKind(input.actor);
      const parsed = parsedScope.success
        ? authenticatedContextSchema.safeParse({
            principal: input.principal,
            actor: input.actor,
            scope: parsedScope.data,
            conditions: input.conditions,
            credential_ref: "pending",
            ...(input.expires_at === undefined
              ? {}
              : { expires_at: input.expires_at }),
          })
        : undefined;
      if (
        !parsed?.success ||
        (kind !== "user" &&
          kind !== "machine" &&
          kind !== "app" &&
          kind !== "agent")
      )
        return invalid();
      const context: AuthenticatedContext = parsed.data;
      // agent의 앱 조건(앱 workspace session의 앱)은 target을 앱에 고정하지 않는다. 앱 없는 대상(SDK 계약,
      // handoff 고정 근거)도 닿아야 하고, 범위는 ledger의 target 판정이 앱 조건으로 가른다.
      if (
        kind !== "agent" &&
        context.conditions.app !== undefined &&
        context.scope.targets.app !== context.conditions.app
      )
        return invalid();
      // 사람 token은 principal `user`이고, pairing한 기기는 `device:<id>`라 입장 한도와 command 결과를 따로 갖는다.
      if (
        kind === "user" &&
        ((input.principal !== "user" && !devicePrincipal(input.principal)) ||
          !context.conditions.process)
      )
        return invalid();
      if (
        kind === "machine" &&
        (!context.conditions.task ||
          !context.conditions.process ||
          context.scope.targets.task !== context.conditions.task ||
          context.scope.operations.length === 0 ||
          Object.keys(context.scope.targets).length === 0)
      )
        return invalid();
      // app 자격은 supervisor가 고정 app·release·process·mode로 요청한다.
      // 조건에 없는 target을 넓혀도 같은 조건으로 고정한다.
      if (kind === "app") {
        // release는 live에 필수다. 준비 전 bundle의 preview는 release 없이 bundle hash로 고정한다.
        const releaseless =
          context.conditions.release === undefined &&
          context.conditions.mode !== undefined &&
          context.conditions.mode !== "live" &&
          context.conditions.bundle_hash !== undefined;
        if (
          !context.conditions.app ||
          (!context.conditions.release && !releaseless) ||
          !context.conditions.process ||
          !context.conditions.mode
        )
          return invalid();
        if (
          context.scope.targets.app !== context.conditions.app ||
          context.scope.targets.release !== context.conditions.release ||
          context.scope.targets.process !== context.conditions.process ||
          context.scope.targets.mode !== context.conditions.mode
        )
          return invalid();
      }
      // agent credential은 session 하나에 묶인다. actor가 그 session이다. turn은 돌고 있을 때만 묶이고, 없으면 turn 밖이다.
      // turn 중에만 쓰는 명령은 그 명령이 turn을 요구해 거절한다.
      if (kind === "agent") {
        const turn = context.conditions.turn;
        if (
          !context.conditions.session ||
          context.conditions.session !== input.actor.slice("agent:".length) ||
          context.scope.targets.session !== context.conditions.session ||
          context.scope.targets.turn !== turn
        )
          return invalid();
      }
      if (
        context.expires_at !== undefined &&
        Date.parse(context.expires_at) <= this.#options.clock.nowMs()
      )
        return invalid();
      const ceiling: CredentialScope = {
        operations: operationCeiling(input.actor, this.#options.operations),
        targets: {},
      };
      // 상한 밖 operation의 이름을 적어 어느 목록이 뒤처졌는지 로그에서 바로 보이게 한다(code는 그대로 invalid_input).
      const outside = context.scope.operations.filter(
        (name) => !ceiling.operations.includes(name),
      );
      if (outside.length > 0) {
        return err({
          code: "invalid_input",
          message: `credential scope has operations outside its ceiling: ${outside.join(", ")}`,
        });
      }
      if (!scopeWithin(context.scope, ceiling)) return invalid();
      const restrict = this.#options.current ?? this.#options.live;
      if (restrict) {
        const current = restrict(structuredClone(context));
        if (!current.ok) return unauthorized();
        if (
          !conditionsMatch(context.conditions, current.value.conditions) ||
          !scopeWithin(context.scope, current.value.scope)
        )
          return invalid();
      }
      const token = randomValue(this.#options.random);
      const credential_ref = randomValue(this.#options.random);
      const digest = digestOf(token);
      if (
        token === credential_ref ||
        this.#records.has(credential_ref) ||
        this.#byDigest.has(digest.hex)
      ) {
        return err({
          code: "unavailable",
          message: "credential generation unavailable",
        });
      }
      context.credential_ref = credential_ref;
      const record: CredentialRecord = {
        digest: digest.bytes,
        digestHex: digest.hex,
        context,
        epoch: this.#options.epoch,
        state: "active",
      };
      this.#records.set(credential_ref, record);
      this.#byDigest.set(digest.hex, record);
      return ok({ token, credential_ref });
    } catch {
      return err({
        code: "unavailable",
        message: "credential generation unavailable",
      });
    }
  }

  async authenticate(
    bearer: string,
  ): Promise<Result<AuthenticatedContext & { scope: CredentialScope }>> {
    try {
      if (typeof bearer !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(bearer)) {
        return this.#denied();
      }
      const digest = digestOf(bearer);
      const found = this.#byDigest.get(digest.hex);
      if (found && constantTimeDigestEqual(found.digest, digest.bytes)) {
        return this.#context(found);
      }
      return this.#denied();
    } catch {
      return this.#denied();
    }
  }

  revalidate(
    ctx: Pick<AuthenticatedContext, "credential_ref">,
  ): Result<AuthenticatedContext & { scope: CredentialScope }> {
    const record = this.#records.get(ctx.credential_ref);
    return record ? this.#context(record) : this.#denied();
  }

  authorize(
    ctx: Pick<AuthenticatedContext, "credential_ref">,
    operation: string,
    target?: CredentialTarget,
  ): Result<void> {
    const current = this.revalidate(ctx);
    return current.ok ? authorize(current.value, operation, target) : current;
  }

  revoke(credentialRef: string): Result<void> {
    return this.#finish(credentialRef, "revoked");
  }

  end(credentialRef: string): Result<void> {
    return this.#finish(credentialRef, "ended");
  }

  // `kind`를 주면 그 actor 종류만 끝낸다. 같은 앱 조건을 가진 앱 workspace agent의 turn credential은 남는다.
  endBy(
    condition: "app" | "task" | "process" | "turn" | "session" | "release",
    value: string,
    kind?: string,
  ): number {
    let ended = 0;
    for (const record of this.#records.values()) {
      if (
        record.state === "active" &&
        record.context.conditions[condition] === value &&
        (kind === undefined || actorKind(record.context.actor) === kind)
      ) {
        record.state = "ended";
        this.#byDigest.delete(record.digestHex);
        ended++;
      }
    }
    return ended;
  }

  #finish(credentialRef: string, state: "revoked" | "ended"): Result<void> {
    const record = this.#records.get(credentialRef);
    if (!record) return unauthorized();
    if (record.state === "active") {
      record.state = state;
      this.#byDigest.delete(record.digestHex);
    }
    return ok(undefined);
  }

  #context(
    record: CredentialRecord,
  ): Result<AuthenticatedContext & { scope: CredentialScope }> {
    if (
      record.state !== "active" ||
      record.epoch !== this.#options.epoch ||
      (record.context.expires_at !== undefined &&
        Date.parse(record.context.expires_at) <= this.#options.clock.nowMs())
    )
      return this.#denied();
    const context = structuredClone(record.context);
    try {
      const live = this.#options.live ?? this.#options.current;
      if (live) {
        const current = live(structuredClone(context));
        if (
          !current.ok ||
          !conditionsMatch(context.conditions, current.value.conditions)
        )
          return this.#denied();
        context.scope = intersectScope(context.scope, current.value.scope);
      }
      return ok(context);
    } catch {
      return this.#denied();
    }
  }

  #denied(): Result<never> {
    try {
      this.#options.logger?.warn({
        component: "identity",
        event: "credential_denied",
      });
    } catch {
      // log sink 고장이 인증 거절의 안전한 오류를 바꾸지 못한다.
    }
    return unauthorized();
  }
}
