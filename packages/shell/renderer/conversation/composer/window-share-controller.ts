import type {
  NativeWindowShareState,
  NativeWindowSummary,
} from "../../../../protocol/lophn-agent/native-windows.ts";
import type { SourceResult } from "../agent-tab-source.ts";

export type WindowShareApi = {
  share(input: {
    session: string;
    message: string;
    window_id: string;
  }): Promise<SourceResult<{ share: NativeWindowShareState }>>;
  unshare(session: string): Promise<SourceResult<{ revoked: boolean }>>;
  status(
    session: string,
  ): Promise<SourceResult<{ share: NativeWindowShareState | null }>>;
};

export type WindowShareSnapshot = {
  readonly staged: NativeWindowSummary | null;
  readonly active: NativeWindowShareState | null;
  readonly unsharing: boolean;
  readonly sending: boolean;
};

export type SharedSendOutcome =
  | { readonly kind: "not_staged" }
  | { readonly kind: "busy" }
  | { readonly kind: "cancelled" }
  | { readonly kind: "aborted" }
  | { readonly kind: "share_failed" }
  | {
      readonly kind: "dispatched";
      readonly session: string;
      readonly message: string;
    };

// 공유 창 선택·전송·해제·상태 조회의 비동기 경합을 단조 epoch으로 직렬화한다.
// ensureSession / 이미지 업로드 / share() await 도중 사용자가 공유를 해제하거나 대화를 전환하면
// 뒤늦은 share 결과를 즉시 unshare로 정리하고 공유 메시지를 전송하지 않는다.
export function createWindowShareController(
  onUpdate: (snapshot: WindowShareSnapshot) => void,
) {
  let epoch = 0;
  let disposed = false;
  let currentSession: string | null = null;
  let staged: NativeWindowSummary | null = null;
  let active: NativeWindowShareState | null = null;
  let unsharing = false;
  let sending = false;

  const emit = () => {
    if (disposed) return;
    onUpdate({ staged, active, unsharing, sending });
  };

  const sessionChanged = (initialSession: string | null): boolean =>
    initialSession !== null && currentSession !== initialSession;

  return {
    snapshot(): WindowShareSnapshot {
      return { staged, active, unsharing, sending };
    },

    setSession(next: string | null) {
      const prev = currentSession;
      currentSession = next;
      // 새 대화(null) → 첫 전송으로 session이 승격되는 경우는 유지하고, 기존 대화 간 전환·새 대화 시작만 초기화한다.
      if (prev !== null && prev !== next) {
        epoch += 1;
        staged = null;
        active = null;
        unsharing = false;
        emit();
      }
    },

    stage(window: NativeWindowSummary | null) {
      if (disposed) return;
      if (window === null) {
        epoch += 1;
        staged = null;
        emit();
        return;
      }
      epoch += 1;
      staged = window;
      emit();
    },

    clearActive() {
      epoch += 1;
      active = null;
      emit();
    },

    async refresh(api: WindowShareApi | undefined, session: string | null) {
      if (disposed) return;
      if (api === undefined || session === null) {
        if (active !== null) {
          active = null;
          emit();
        }
        return;
      }
      const reqEpoch = epoch;
      const res = await api.status(session);
      if (disposed || reqEpoch !== epoch || currentSession !== session) return;
      if (res.ok) {
        active = res.value.share;
        emit();
      }
    },

    async unshare(
      api: WindowShareApi | undefined,
      session: string | null,
    ): Promise<boolean> {
      const previousActive = active;
      epoch += 1;
      staged = null;
      if (api === undefined || session === null) {
        active = null;
        emit();
        return true;
      }
      // 서버 해제 성공을 확인하기 전까지 active 배너를 숨기지 않고 unsharing 상태로 표시한다.
      unsharing = true;
      emit();
      const res = await api.unshare(session);
      if (disposed) return res.ok;
      unsharing = false;
      if (res.ok) {
        active = null;
        emit();
        return true;
      }
      // 서버 해제가 실패하면 실제 서버 상태를 재조회해 반영하고, 재조회마저 실패하면 기존 active를 유지해 다시 해제할 수 있게 한다.
      if (currentSession === session) {
        const refreshed = await api.status(session).catch(() => null);
        if (!disposed && currentSession === session) {
          active = refreshed?.ok ? refreshed.value.share : previousActive;
        }
      }
      emit();
      return false;
    },

    async sendWithStagedWindow<TContent>(params: {
      readonly api: WindowShareApi | undefined;
      readonly ensureSession: () => Promise<string | null>;
      readonly prepareContent: (target: string) => Promise<TContent | null>;
      readonly createMessageId: () => string;
      readonly dispatch: (
        content: TContent,
        target: string,
        messageId: string,
      ) => Promise<void>;
    }): Promise<SharedSendOutcome> {
      if (staged === null || params.api === undefined) {
        return { kind: "not_staged" };
      }
      if (sending) {
        return { kind: "busy" };
      }
      const gen = epoch;
      const chosen = staged;
      const initialSession = currentSession;
      sending = true;
      emit();
      try {
        const target = await params.ensureSession();
        if (target === null) return { kind: "aborted" };
        if (disposed || epoch !== gen || sessionChanged(initialSession)) {
          return { kind: "cancelled" };
        }
        const content = await params.prepareContent(target);
        if (content === null) return { kind: "aborted" };
        if (disposed || epoch !== gen || sessionChanged(initialSession)) {
          return { kind: "cancelled" };
        }

        const messageId = params.createMessageId();
        const shared = await params.api.share({
          session: target,
          message: messageId,
          window_id: chosen.window_id,
        });

        if (disposed || epoch !== gen || sessionChanged(initialSession)) {
          // 비동기 share()가 끝난 직후 이미 해제·전환된 상태면 서버 측 공유를 즉시 폐기하고 전송하지 않는다.
          if (shared.ok) {
            await params.api.unshare(target).catch(() => undefined);
          }
          return { kind: "cancelled" };
        }

        if (!shared.ok) {
          staged = null;
          emit();
          return { kind: "share_failed" };
        }

        staged = null;
        active = shared.value.share;
        emit();
        await params.dispatch(content, target, messageId);
        return { kind: "dispatched", session: target, message: messageId };
      } finally {
        sending = false;
        emit();
      }
    },

    dispose() {
      disposed = true;
      epoch += 1;
      staged = null;
      active = null;
    },
  };
}
