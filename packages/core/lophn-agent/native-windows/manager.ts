import type { IdSource, Result } from "../../../base/mod.ts";
import { err, ok } from "../../../base/mod.ts";
import type { AskedCall } from "../../../protocol/approvals/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import type {
  NativeWindowObservation,
  NativeWindowShareState,
  NativeWindowSummary,
} from "../../../protocol/lophn-agent/native-windows.ts";
import type {
  ExecutionContext,
  PermissionMode,
  TurnMode,
} from "../../../protocol/lophn-agent/turn-values.ts";
import type {
  AgentId,
  Workspace,
} from "../../../protocol/lophn-agent/workspaces.ts";
import type { Approvals, JudgeWho } from "../../approvals/ports.ts";
import type {
  ControlIdentity,
  NativeWindowBackend,
  WindowIdentity,
} from "./types.ts";

export type SessionEligibility =
  | { readonly eligible: true }
  | {
      readonly eligible: false;
      readonly code: "not_found" | "forbidden";
      readonly message: string;
    };

export type InvokeCaller = {
  readonly agent: AgentId;
  readonly workspace: Workspace | null;
  readonly mode: PermissionMode;
  readonly context: ExecutionContext;
};

export type NativeWindowManagerDeps = {
  readonly backend: NativeWindowBackend;
  readonly approvals: Pick<
    Approvals,
    | "judge"
    | "openTurnRequest"
    | "waitTurnDecision"
    | "cancelTurnRequest"
    | "publishDenial"
  >;
  readonly ids: Pick<IdSource, "newId">;
  readonly redact: (text: string) => string | null;
  readonly sessionEligibility: (
    session: string,
  ) => Promise<Result<SessionEligibility>> | Result<SessionEligibility>;
  // true면 로컬 writer가 새 next_turn 전송과 불변 본문 해시를 확정한 공유만 활성화한다(기존 ledger row 보충 금지).
  readonly requireConfirmedSend?: boolean;
  // share 시점에 대상 message ID가 아직 ledger에 없는 새 메시지인지 확인한다.
  readonly checkMessageIsNew?: (
    session: string,
    message: string,
  ) => Promise<Result<void>> | Result<void>;
  // 활성 turn의 원래 요청 메시지가 불변 본문 해시와 같고 새 steer가 끼어들지 않았는지 검증한다.
  readonly verifyActiveTurnRequest: (
    session: string,
    turn: string,
    message: string,
    expectedBodyHash: string,
  ) => Promise<Result<void>> | Result<void>;
  readonly settleMs?: number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly onChanged?: (session: string) => void;
};

export type InvokeOutcome = {
  readonly share_id: string;
  // 호출 결과와 재관찰 증거를 분리한다. 픽셀/제목/버튼 변화만으로는 요청한 업무 성공(verified)을 자동 확정하지 않는다.
  readonly status: "uncertain";
  readonly invocation: {
    readonly dispatched: boolean;
    readonly accepted: boolean;
  };
  readonly reobservation: {
    readonly available: boolean;
    readonly screenshot_changed: boolean;
    readonly title_changed: boolean;
    readonly buttons_changed: boolean;
  };
  readonly verified: false;
  readonly summary: string;
  readonly observation?: NativeWindowObservation;
};

type StoredControl = {
  readonly ref: string;
  readonly control: ControlIdentity;
  readonly displayName: string;
};

type StoredObservation = {
  readonly id: string;
  readonly generation: number;
  readonly refPrefix: string;
  readonly screenshotSha256: string;
  readonly rawWindowTitle: string;
  readonly buttonsSignature: string;
  readonly controls: ReadonlyMap<string, StoredControl>;
};

type ActiveShare = {
  readonly shareId: string;
  readonly session: Id<"ses">;
  readonly message: Id<"msg">;
  writerConfirmed: boolean;
  boundBodyHash: string | null;
  turn: Id<"trn"> | null;
  state: "pending_turn" | "active" | "revoked" | "ended";
  window: WindowIdentity;
  generation: number;
  latestObservation: StoredObservation | null;
  invokeCount: number;
  inFlight: boolean;
  pendingRequestId: string | null;
  readonly abortController: AbortController;
};

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function sameWindowIdentity(a: WindowIdentity, b: WindowIdentity): boolean {
  return (
    a.hwnd.toLowerCase() === b.hwnd.toLowerCase() &&
    a.pid === b.pid &&
    a.process_start_time === b.process_start_time &&
    a.process_name.toLowerCase() === b.process_name.toLowerCase() &&
    a.class_name === b.class_name
  );
}

function buttonsSignature(buttons: readonly ControlIdentity[]): string {
  return JSON.stringify(
    buttons.map((b) => [b.runtime_id, b.automation_id, b.name, b.class_name]),
  );
}

function normalizedDisplayName(name: string): string {
  return name.trim().toLowerCase();
}

function shareStateOf(share: ActiveShare): NativeWindowShareState | null {
  if (share.state !== "pending_turn" && share.state !== "active") return null;
  return {
    share_id: share.shareId,
    session: share.session,
    message: share.message,
    turn: share.turn,
    state: share.state,
    app_name: share.window.app_name,
    process_name: share.window.process_name,
    title: share.window.title,
    invoked: share.invokeCount > 0,
  };
}

export type NativeWindowManager = {
  list(): Promise<
    Result<{
      available: boolean;
      reason?: string;
      windows: NativeWindowSummary[];
    }>
  >;
  share(input: {
    session: Id<"ses">;
    message: Id<"msg">;
    window_id: string;
  }): Promise<Result<{ share: NativeWindowShareState }>>;
  unshare(session: string): { revoked: boolean };
  status(session: string): NativeWindowShareState | null;
  activeTurnBinding(
    session: string,
    turn: string,
  ): {
    readonly message: Id<"msg">;
    readonly bodyHash: string | null;
    readonly writerConfirmed: boolean;
    readonly share: NativeWindowShareState;
  } | null;
  observe(input: {
    session: Id<"ses">;
    turn: Id<"trn">;
    turn_input_message?: string;
    turn_mode?: TurnMode;
  }): Promise<Result<NativeWindowObservation>>;
  invoke(
    input: {
      session: Id<"ses">;
      turn: Id<"trn">;
      tool_call: Id<"tcl">;
      ref: string;
    },
    caller: InvokeCaller,
  ): Promise<Result<InvokeOutcome>>;
  confirmLocalNextTurnSend(
    session: string,
    message: string,
    bodyHash: string,
  ): void;
  onMessageMutated(session: string, message: string): void;
  onTurnSteered(session: string, message?: string, targetTurn?: string): void;
  onTurnStarted(
    session: string,
    turn: Id<"trn">,
    inputMessage: string,
    turnMode: TurnMode,
  ): void;
  onTurnEnded(session: string, turn: string): void;
  onSessionEnded(session: string): void;
  onMessageRemoved(session: string, message: string): void;
  dispose(): void;
};

export function createNativeWindowManager(
  deps: NativeWindowManagerDeps,
): NativeWindowManager {
  const listedWindows = new Map<string, WindowIdentity>();
  const shares = new Map<string, ActiveShare>();
  // 비동기 share() 준비 중 unshare()/세션 종료/새 share()가 끼어들면 뒤늦은 share() 활성화를 차단한다.
  const sessionEpoch = new Map<string, number>();
  const inFlightShares = new Map<string, number>();
  let disposed = false;
  let shareSeq = 0;
  let listSeq = 0;
  const requireConfirmedSend = deps.requireConfirmedSend === true;
  const settleMs = deps.settleMs ?? 150;
  const sleep = deps.sleep ?? defaultSleep;

  function bumpEpoch(session: string): number {
    const next = (sessionEpoch.get(session) ?? 0) + 1;
    sessionEpoch.set(session, next);
    return next;
  }

  function revokeShare(
    session: string,
    targetState: "revoked" | "ended",
    cancelCause: "turn_ended" | "session_closed" | "restart",
  ): boolean {
    bumpEpoch(session);
    const hadInFlight = inFlightShares.delete(session);
    const share = shares.get(session);
    if (share === undefined) {
      if (hadInFlight) deps.onChanged?.(session);
      return hadInFlight;
    }
    share.state = targetState;
    share.latestObservation = null;
    shares.delete(session);
    const pendingId = share.pendingRequestId;
    share.pendingRequestId = null;
    share.abortController.abort();
    if (pendingId !== null) {
      deps.approvals.cancelTurnRequest?.(pendingId, cancelCause);
    }
    deps.onChanged?.(session);
    return true;
  }

  function isShareStillActive(
    share: ActiveShare,
    session: string,
    turn: string,
  ): boolean {
    return (
      !disposed &&
      shares.get(session) === share &&
      share.state === "active" &&
      share.turn === turn &&
      !share.abortController.signal.aborted
    );
  }

  function hasValidConfirmation(share: ActiveShare): boolean {
    if (!requireConfirmedSend) return true;
    return (
      share.writerConfirmed &&
      share.boundBodyHash !== null &&
      share.boundBodyHash.trim() !== ""
    );
  }

  function activeShareForTurn(
    session: string,
    turn: string,
  ): Result<ActiveShare> {
    const share = shares.get(session);
    if (
      share === undefined ||
      share.state !== "active" ||
      share.turn !== turn
    ) {
      return err({
        code: "forbidden",
        message: "No native window is shared for this turn.",
      });
    }
    if (!hasValidConfirmation(share)) {
      revokeShare(session, "revoked", "turn_ended");
      return err({
        code: "forbidden",
        message:
          "Window sharing was not confirmed by a local next-turn message send.",
      });
    }
    return ok(share);
  }

  async function verifyTurnRequestStillIntact(
    share: ActiveShare,
    session: string,
    turn: string,
  ): Promise<Result<void>> {
    if (!hasValidConfirmation(share)) {
      revokeShare(session, "revoked", "turn_ended");
      return err({
        code: "forbidden",
        message:
          "Window sharing was not confirmed by a local next-turn message send.",
      });
    }
    const verified = await deps.verifyActiveTurnRequest(
      session,
      turn,
      share.message,
      share.boundBodyHash ?? "",
    );
    if (!isShareStillActive(share, session, turn)) {
      return err({
        code: "forbidden",
        message: "Window sharing ended during request verification.",
      });
    }
    // 조회 장애는 이번 동작만 막는다. 요청 변경이 확인된 경우에만 승인까지 취소한다.
    if (!verified.ok && verified.error.code === "forbidden") {
      revokeShare(session, "revoked", "turn_ended");
    }
    return verified;
  }

  function recordObservation(
    share: ActiveShare,
    raw: {
      window_title: string;
      screenshot_png_base64: string;
      screenshot_sha256: string;
      buttons: readonly ControlIdentity[];
      non_invokable_button_count: number;
    },
  ): Result<NativeWindowObservation> {
    const redactedTitle = deps.redact(raw.window_title);
    const redactedApp = deps.redact(share.window.app_name);
    if (redactedTitle === null || redactedApp === null) {
      return err({
        code: "unavailable",
        message: "Redaction is not ready for window observation.",
      });
    }

    const generation = share.generation + 1;
    const observationId = `${share.shareId}:obs:${generation}`;
    const refPrefix = `wref_${share.shareId}_${generation}_`;
    const controls = new Map<string, StoredControl>();
    const publicButtons: { ref: string; name: string }[] = [];
    let unnamedSkipped = 0;

    for (let i = 0; i < raw.buttons.length; i += 1) {
      const control = raw.buttons[i];
      const redactedName = deps.redact(control.name);
      if (redactedName === null) {
        return err({
          code: "unavailable",
          message: "Redaction is not ready for window observation.",
        });
      }
      // 이름이 없는 버튼은 승인 카드에서 사람이 식별할 수 없으므로 관찰 목록에서도 제외한다.
      if (redactedName.trim() === "") {
        unnamedSkipped += 1;
        continue;
      }
      // 공유 ID와 관찰 세대를 ref에 묶어 새 공유나 다른 turn에서 이전 ref가 우연히 충돌하지 않게 한다.
      const ref = `${refPrefix}${i}`;
      controls.set(ref, {
        ref,
        control,
        displayName: redactedName.trim(),
      });
      publicButtons.push({ ref, name: redactedName.trim() });
    }

    share.generation = generation;
    share.window = { ...share.window, title: raw.window_title };
    share.latestObservation = {
      id: observationId,
      generation,
      refPrefix,
      screenshotSha256: raw.screenshot_sha256,
      rawWindowTitle: raw.window_title,
      buttonsSignature: buttonsSignature(raw.buttons),
      controls,
    };

    return ok({
      share_id: share.shareId,
      observation_id: observationId,
      app_name: redactedApp || share.window.process_name,
      window_title: redactedTitle,
      buttons: publicButtons,
      non_invokable_button_count:
        raw.non_invokable_button_count + unnamedSkipped,
      image: {
        media_type: "image/png",
        data_base64: raw.screenshot_png_base64,
      },
    });
  }

  return {
    async list() {
      const listed = await deps.backend.list();
      if (!listed.ok) return listed;
      if (!listed.value.available) {
        listedWindows.clear();
        return ok({
          available: false,
          reason: listed.value.reason,
          windows: [],
        });
      }
      listedWindows.clear();
      const summaries: NativeWindowSummary[] = [];
      for (const win of listed.value.windows) {
        listSeq += 1;
        const windowId = `win_${listSeq}_${win.hwnd}_${win.pid}`;
        listedWindows.set(windowId, win);
        summaries.push({
          window_id: windowId,
          app_name: win.app_name,
          process_name: win.process_name,
          title: win.title,
        });
      }
      return ok({ available: true, windows: summaries });
    },

    async share(input) {
      if (disposed) {
        return err({
          code: "forbidden",
          message: "Window sharing is no longer available.",
        });
      }
      const epoch = bumpEpoch(input.session);
      inFlightShares.set(input.session, epoch);

      try {
        const eligibility = await deps.sessionEligibility(input.session);
        if (disposed || sessionEpoch.get(input.session) !== epoch) {
          return err({
            code: "forbidden",
            message: "Window sharing was cancelled before it completed.",
          });
        }
        if (!eligibility.ok) return eligibility;
        if (!eligibility.value.eligible) {
          return err({
            code: eligibility.value.code,
            message: eligibility.value.message,
          });
        }

        if (deps.checkMessageIsNew !== undefined) {
          const isNew = await deps.checkMessageIsNew(
            input.session,
            input.message,
          );
          if (disposed || sessionEpoch.get(input.session) !== epoch) {
            return err({
              code: "forbidden",
              message: "Window sharing was cancelled before it completed.",
            });
          }
          if (!isNew.ok) return isNew;
        }

        const selected = listedWindows.get(input.window_id);
        if (selected === undefined) {
          return err({
            code: "not_found",
            message:
              "The selected window is no longer available. Refresh the window list and choose again.",
          });
        }

        // 공유 시점에 대상 창이 여전히 열려 있고 신원이 같은지 OS에서 다시 확인한다.
        const freshList = await deps.backend.list();
        if (disposed || sessionEpoch.get(input.session) !== epoch) {
          return err({
            code: "forbidden",
            message: "Window sharing was cancelled before it completed.",
          });
        }
        if (!freshList.ok) return freshList;
        if (!freshList.value.available) {
          return err({
            code: "unavailable",
            message: freshList.value.reason,
          });
        }
        const sameHwnd = freshList.value.windows.find(
          (w) => w.hwnd.toLowerCase() === selected.hwnd.toLowerCase(),
        );
        if (sameHwnd === undefined) {
          return err({
            code: "not_found",
            message:
              "The selected window was closed or is no longer shareable.",
          });
        }
        if (!sameWindowIdentity(sameHwnd, selected)) {
          return err({
            code: "conflict",
            message: "The selected window identity changed before sharing.",
          });
        }

        if (shares.has(input.session)) {
          const prev = shares.get(input.session)!;
          prev.state = "revoked";
          prev.latestObservation = null;
          shares.delete(input.session);
          const pendingId = prev.pendingRequestId;
          prev.pendingRequestId = null;
          prev.abortController.abort();
          if (pendingId !== null) {
            deps.approvals.cancelTurnRequest?.(pendingId, "turn_ended");
          }
        }

        shareSeq += 1;
        const share: ActiveShare = {
          shareId: `nws_${shareSeq}_${deps.ids.newId("tcl").slice(4)}`,
          session: input.session,
          message: input.message,
          writerConfirmed: false,
          boundBodyHash: null,
          turn: null,
          state: "pending_turn",
          window: sameHwnd,
          generation: 0,
          latestObservation: null,
          invokeCount: 0,
          inFlight: false,
          pendingRequestId: null,
          abortController: new AbortController(),
        };
        shares.set(input.session, share);
        deps.onChanged?.(input.session);
        return ok({ share: shareStateOf(share)! });
      } finally {
        if (inFlightShares.get(input.session) === epoch) {
          inFlightShares.delete(input.session);
        }
      }
    },

    unshare(session) {
      return { revoked: revokeShare(session, "revoked", "turn_ended") };
    },

    status(session) {
      const share = shares.get(session);
      return share === undefined ? null : shareStateOf(share);
    },

    activeTurnBinding(session, turn) {
      const share = shares.get(session);
      if (
        share === undefined ||
        share.state !== "active" ||
        share.turn !== turn ||
        !hasValidConfirmation(share)
      ) {
        return null;
      }
      const state = shareStateOf(share);
      if (state === null) return null;
      return {
        message: share.message,
        bodyHash: share.boundBodyHash,
        writerConfirmed: share.writerConfirmed,
        share: state,
      };
    },

    async observe(input) {
      if (input.turn_mode !== undefined && input.turn_mode !== "attended") {
        const existing = shares.get(input.session);
        if (
          existing !== undefined &&
          (existing.turn === input.turn ||
            (existing.state === "pending_turn" &&
              existing.message === input.turn_input_message))
        ) {
          revokeShare(input.session, "revoked", "turn_ended");
        }
        return err({
          code: "forbidden",
          message: "Native window sharing is only permitted in attended turns.",
        });
      }
      const existing = shares.get(input.session);
      if (
        existing !== undefined &&
        existing.state === "pending_turn" &&
        input.turn_input_message !== undefined &&
        existing.message === input.turn_input_message
      ) {
        if (!hasValidConfirmation(existing)) {
          revokeShare(input.session, "revoked", "turn_ended");
          return err({
            code: "forbidden",
            message:
              "Window sharing was not confirmed by a local next-turn message send.",
          });
        }
        existing.state = "active";
        existing.turn = input.turn;
        deps.onChanged?.(input.session);
      }
      const found = activeShareForTurn(input.session, input.turn);
      if (!found.ok) return found;
      const share = found.value;

      const intact = await verifyTurnRequestStillIntact(
        share,
        input.session,
        input.turn,
      );
      if (!intact.ok) return intact;

      const observed = await deps.backend.observe(
        share.window,
        share.abortController.signal,
      );

      // 비동기 관찰 도중 공유가 해제되거나 turn이 끝났으면 결과를 내보내지 않는다.
      if (!isShareStillActive(share, input.session, input.turn)) {
        return err({
          code: "forbidden",
          message: "Window sharing ended during observation.",
        });
      }

      if (!observed.ok) {
        if (
          observed.error.code === "not_found" ||
          observed.error.code === "conflict"
        ) {
          share.latestObservation = null;
        }
        return observed;
      }

      return recordObservation(share, observed.value);
    },

    async invoke(input, caller) {
      const ref = input.ref.trim();
      if (ref === "") {
        return err({
          code: "invalid_input",
          message: "Button reference must not be empty.",
        });
      }

      const found = activeShareForTurn(input.session, input.turn);
      if (!found.ok) return found;
      const share = found.value;

      const intact = await verifyTurnRequestStillIntact(
        share,
        input.session,
        input.turn,
      );
      if (!intact.ok) return intact;

      if (share.invokeCount > 0) {
        return err({
          code: "conflict",
          message: "At most one button invocation is allowed per shared turn.",
        });
      }

      if (share.inFlight) {
        return err({
          code: "conflict",
          message:
            "Another button invocation is already pending or in progress for this turn.",
        });
      }

      const beforeObs = share.latestObservation;
      if (beforeObs === null) {
        return err({
          code: "conflict",
          message:
            "Observe the shared window first to obtain a valid button reference.",
        });
      }

      const storedControl = ref.startsWith(beforeObs.refPrefix)
        ? beforeObs.controls.get(ref)
        : undefined;
      if (storedControl === undefined) {
        return err({
          code: "conflict",
          message:
            "The button reference is stale or does not belong to the latest observation of this shared window.",
        });
      }

      share.inFlight = true;
      try {
        // 1. 승인 카드를 열기 직전 대상 창·컨트롤·접근성 동작 가능 여부를 먼저 확인한다.
        const preVerified = await deps.backend.verify(
          share.window,
          storedControl.control,
          share.abortController.signal,
        );
        if (!isShareStillActive(share, input.session, input.turn)) {
          return err({
            code: "forbidden",
            message: "Window sharing ended before approval could be requested.",
          });
        }
        if (!preVerified.ok) {
          if (
            preVerified.error.code === "not_found" ||
            preVerified.error.code === "conflict"
          ) {
            share.latestObservation = null;
          }
          return preVerified;
        }

        const redactedApp = deps.redact(share.window.app_name);
        const redactedTitle = deps.redact(preVerified.value.window_title);
        const redactedButton = deps.redact(preVerified.value.control_name);
        if (
          redactedApp === null ||
          redactedTitle === null ||
          redactedButton === null
        ) {
          return err({
            code: "unavailable",
            message: "Redaction is not ready for window action approval.",
          });
        }
        const trimmedButton = redactedButton.trim();
        if (trimmedButton === "") {
          return err({
            code: "unavailable",
            message:
              "The target button has no visible accessible name and cannot be safely approved.",
          });
        }
        // 승인 카드 표시 정보(버튼 이름)로 사람이 구분할 수 없는 동일 이름 후보가 여럿이면 승인 전에 차단한다.
        const normalizedTarget = normalizedDisplayName(trimmedButton);
        let matchingDisplayCount = 0;
        for (const candidate of beforeObs.controls.values()) {
          if (
            normalizedDisplayName(candidate.displayName) === normalizedTarget
          ) {
            matchingDisplayCount += 1;
          }
        }
        if (matchingDisplayCount > 1) {
          return err({
            code: "conflict",
            message:
              "Multiple buttons share the same display name in the shared window and cannot be safely distinguished for approval.",
          });
        }

        const subject: AskedCall = {
          kind: "native_window_action",
          app: redactedApp.trim() || share.window.process_name,
          window_title: redactedTitle.trim() || "(untitled window)",
          button: trimmedButton,
        };

        // 2. 통합 판정 엔진으로 실행 맥락(attended/unattended/team_child)과 권한 단계(read_only 등)를 판정한다.
        const judgeWho: JudgeWho = {
          agent: caller.agent,
          session: input.session,
          workspace: caller.workspace,
          mode: caller.mode,
          context: caller.context,
          tool: "window.click_button",
        };
        const judged = await deps.approvals.judge(subject, judgeWho);
        if (!judged.ok) return judged;

        if (judged.value.kind === "deny") {
          deps.approvals.publishDenial(
            {
              session: input.session,
              turn: input.turn,
              tool_call: input.tool_call,
            },
            judged.value.denial,
          );
          return err({
            code: "forbidden",
            message: judged.value.denial.message,
          });
        }
        if (judged.value.kind !== "ask") {
          return err({
            code: "forbidden",
            message:
              "Native window button actions always require explicit one-time local user approval.",
          });
        }

        // 3. 기존 승인 카드로 로컬 사용자의 일회성 승인(once | reject)을 받는다.
        const opened = deps.approvals.openTurnRequest(
          {
            session: input.session,
            turn: input.turn,
            tool_call: input.tool_call,
            workspace: caller.workspace,
            toParent: false,
          },
          subject,
          {
            allowedChoices: ["once", "reject"],
            reason: judged.value.reason,
            outsideRewind: true,
            alwaysPatterns: [],
          },
        );
        if (!opened.ok) return opened;

        if (!isShareStillActive(share, input.session, input.turn)) {
          deps.approvals.cancelTurnRequest?.(opened.value.id, "turn_ended");
          return err({
            code: "forbidden",
            message: "Window sharing ended before approval could complete.",
          });
        }

        share.pendingRequestId = opened.value.id;
        const decision = await deps.approvals.waitTurnDecision(opened.value.id);
        if (share.pendingRequestId === opened.value.id) {
          share.pendingRequestId = null;
        }

        if (decision.outcome === "reject") {
          return err({
            code: "forbidden",
            message:
              decision.reason !== null && decision.reason.trim() !== ""
                ? `The local user rejected this window action: ${decision.reason}`
                : "The local user rejected this window action.",
          });
        }
        if (decision.outcome === "cancelled") {
          return err({
            code: "forbidden",
            message:
              "The pending window action approval was cancelled before execution.",
          });
        }
        if (decision.scope !== "once") {
          return err({
            code: "forbidden",
            message:
              "Only one-time local approval is permitted for native window actions.",
          });
        }

        // 4. 승인 직후 및 helper COMMIT 직전에 활성 공유·turn·원래 요청/steer 없음·최신 참조·단일 실행 한도를 재확인하는 공통 관문.
        const checkDispatchValid = async (): Promise<Result<void>> => {
          if (!isShareStillActive(share, input.session, input.turn)) {
            return err({
              code: "forbidden",
              message:
                "Window sharing ended before the button action was delivered.",
            });
          }
          const reqStillIntact = await verifyTurnRequestStillIntact(
            share,
            input.session,
            input.turn,
          );
          if (!reqStillIntact.ok) return reqStillIntact;
          if (!isShareStillActive(share, input.session, input.turn)) {
            return err({
              code: "forbidden",
              message:
                "Window sharing ended before the button action was delivered.",
            });
          }
          if (share.invokeCount > 0) {
            return err({
              code: "conflict",
              message:
                "At most one button invocation is allowed per shared turn.",
            });
          }
          if (
            share.latestObservation?.id !== beforeObs.id ||
            !ref.startsWith(beforeObs.refPrefix)
          ) {
            return err({
              code: "conflict",
              message:
                "The button reference became stale before the action was delivered.",
            });
          }
          return ok(undefined);
        };

        const preDispatch = await checkDispatchValid();
        if (!preDispatch.ok) return preDispatch;

        // 5. OS helper 2단계 commit(사전 UIA 탐색 → beforeCommit 최종 승인/공유/turn/원래 요청/참조 재확인 → COMMIT →
        //    helper 내부 최종 데스크톱·창·컨트롤·표시 유일성 재검증 직후 정확히 1회 Invoke).
        const invoked = await deps.backend.invoke(
          share.window,
          storedControl.control,
          share.abortController.signal,
          { beforeCommit: checkDispatchValid },
        );
        if (!invoked.ok && !invoked.dispatched) {
          if (invoked.code === "not_found" || invoked.code === "conflict") {
            share.latestObservation = null;
          }
          return err({ code: invoked.code, message: invoked.message });
        }

        // 앱에 전달됐거나 전달 가능성이 있는(uncertain) 모든 경우 이 turn의 1회 실행 한도를 확정 소진한다.
        share.invokeCount = 1;
        deps.onChanged?.(input.session);

        if (!invoked.ok && invoked.dispatched) {
          share.latestObservation = null;
          return ok({
            share_id: share.shareId,
            status: "uncertain",
            invocation: { dispatched: true, accepted: false },
            reobservation: {
              available: false,
              screenshot_changed: false,
              title_changed: false,
              buttons_changed: false,
            },
            verified: false,
            summary: `Button invocation outcome is uncertain (${invoked.message}). The single invocation budget for this turn is consumed. Do not report success and do not retry automatically.`,
          });
        }

        // 6. UIA 호출 완료 후 같은 창을 재관찰해 객관적 재관찰 증거를 수집한다.
        await sleep(settleMs, share.abortController.signal);
        if (!isShareStillActive(share, input.session, input.turn)) {
          return ok({
            share_id: share.shareId,
            status: "uncertain",
            invocation: { dispatched: true, accepted: true },
            reobservation: {
              available: false,
              screenshot_changed: false,
              title_changed: false,
              buttons_changed: false,
            },
            verified: false,
            summary:
              "The button invoke call completed, but sharing or the turn ended before post-action verification could observe the window. Do not report success and do not assume rollback.",
          });
        }

        const reobserved = await deps.backend.observe(
          share.window,
          share.abortController.signal,
        );
        if (!isShareStillActive(share, input.session, input.turn)) {
          return ok({
            share_id: share.shareId,
            status: "uncertain",
            invocation: { dispatched: true, accepted: true },
            reobservation: {
              available: false,
              screenshot_changed: false,
              title_changed: false,
              buttons_changed: false,
            },
            verified: false,
            summary:
              "The button invoke call completed, but sharing or the turn ended before post-action verification completed. Actions already delivered to the app are not rolled back.",
          });
        }
        if (!reobserved.ok) {
          share.latestObservation = null;
          return ok({
            share_id: share.shareId,
            status: "uncertain",
            invocation: { dispatched: true, accepted: true },
            reobservation: {
              available: false,
              screenshot_changed: false,
              title_changed: false,
              buttons_changed: false,
            },
            verified: false,
            summary: `The button invoke call completed, but post-action verification could not re-observe the shared window (${reobserved.error.message}). Do not report success and do not retry automatically.`,
          });
        }

        const nextSig = buttonsSignature(reobserved.value.buttons);
        const screenshotChanged =
          reobserved.value.screenshot_sha256 !== beforeObs.screenshotSha256;
        const titleChanged =
          reobserved.value.window_title !== beforeObs.rawWindowTitle;
        const buttonsChanged = nextSig !== beforeObs.buttonsSignature;

        const recorded = recordObservation(share, reobserved.value);
        if (!recorded.ok) {
          return ok({
            share_id: share.shareId,
            status: "uncertain",
            invocation: { dispatched: true, accepted: true },
            reobservation: {
              available: false,
              screenshot_changed: false,
              title_changed: false,
              buttons_changed: false,
            },
            verified: false,
            summary:
              "The button invoke call completed, but post-action observation could not be prepared safely. Do not report success and do not retry automatically.",
          });
        }

        const anyVisualDiff =
          screenshotChanged || titleChanged || buttonsChanged;
        return ok({
          share_id: share.shareId,
          status: "uncertain",
          invocation: { dispatched: true, accepted: true },
          reobservation: {
            available: true,
            screenshot_changed: screenshotChanged,
            title_changed: titleChanged,
            buttons_changed: buttonsChanged,
          },
          verified: false,
          summary: anyVisualDiff
            ? `Invoked "${subject.button}" in ${subject.app} and re-observed the shared window (screenshot_changed=${screenshotChanged}, title_changed=${titleChanged}, buttons_changed=${buttonsChanged}). A visual or metadata diff alone does not confirm the requested outcome: inspect the attached re-observation screenshot and report success only if the requested change is actually visible; otherwise report uncertain and do not retry.`
            : `Invoked "${subject.button}" in ${subject.app} and re-observed the shared window, but no screenshot, title, or button change was detected. Inspect the attached screenshot; do not report success unless the requested change is clearly visible, and do not retry automatically.`,
          observation: recorded.value,
        });
      } finally {
        share.inFlight = false;
      }
    },

    confirmLocalNextTurnSend(session, message, bodyHash) {
      if (bodyHash.trim() === "") return;
      const share = shares.get(session);
      if (
        share !== undefined &&
        share.state === "pending_turn" &&
        share.message === message &&
        !share.writerConfirmed
      ) {
        share.writerConfirmed = true;
        share.boundBodyHash = bodyHash;
      }
    },

    onMessageMutated(session, message) {
      const share = shares.get(session);
      if (
        share !== undefined &&
        share.state === "pending_turn" &&
        share.message === message
      ) {
        revokeShare(session, "revoked", "turn_ended");
      }
    },

    onTurnSteered(session, message, targetTurn) {
      const share = shares.get(session);
      if (share === undefined) return;
      if (share.state === "active") {
        // 커밋된 steer가 다른 turn을 향한 것이면 현재 활성 turn의 공유를 잘못 취소하지 않는다.
        if (targetTurn !== undefined && share.turn !== targetTurn) return;
        revokeShare(session, "revoked", "turn_ended");
        return;
      }
      if (
        share.state === "pending_turn" &&
        targetTurn === undefined &&
        (message === undefined || share.message === message)
      ) {
        revokeShare(session, "revoked", "turn_ended");
      }
    },

    onTurnStarted(session, turn, inputMessage, turnMode) {
      const share = shares.get(session);
      if (share === undefined) return;
      if (share.state === "active") {
        // 이전 turn의 공유가 남아 있으면 즉시 폐기한다.
        revokeShare(session, "ended", "turn_ended");
        return;
      }
      if (share.state === "pending_turn" && share.message === inputMessage) {
        if (turnMode !== "attended" || !hasValidConfirmation(share)) {
          revokeShare(session, "revoked", "turn_ended");
          return;
        }
        share.state = "active";
        share.turn = turn;
        deps.onChanged?.(session);
      }
    },

    onTurnEnded(session, turn) {
      const share = shares.get(session);
      if (share === undefined) return;
      if (
        share.state === "active" &&
        (share.turn === turn || share.turn === null)
      ) {
        revokeShare(session, "ended", "turn_ended");
      }
    },

    onSessionEnded(session) {
      revokeShare(session, "ended", "session_closed");
    },

    onMessageRemoved(session, message) {
      const share = shares.get(session);
      if (
        share !== undefined &&
        share.state === "pending_turn" &&
        share.message === message
      ) {
        revokeShare(session, "revoked", "turn_ended");
      }
    },

    dispose() {
      disposed = true;
      for (const session of [...inFlightShares.keys()]) {
        bumpEpoch(session);
      }
      inFlightShares.clear();
      for (const session of [...shares.keys()]) {
        revokeShare(session, "ended", "restart");
      }
      listedWindows.clear();
    },
  };
}
