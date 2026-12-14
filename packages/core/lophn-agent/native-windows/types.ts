import type { ErrorCode, Result } from "../../../base/mod.ts";

// OS에서 검증한 네이티브 창 신원이다. HWND 재사용·창 교체·신원 변경을 잡으려고 pid·시작 시각·class 이름을 함께 쥔다.
export type WindowIdentity = {
  readonly hwnd: string;
  readonly pid: number;
  readonly process_start_time: string;
  readonly process_name: string;
  readonly app_name: string;
  readonly class_name: string;
  readonly title: string;
};

// 최신 관찰의 UI Automation 버튼 신원이다. 호출 직전 재검증과 교체·모호함 감지에 쓴다.
export type ControlIdentity = {
  readonly runtime_id: readonly number[];
  readonly automation_id: string;
  readonly name: string;
  readonly class_name: string;
  readonly tree_path: readonly number[];
};

export type BackendListResult =
  | { readonly available: true; readonly windows: readonly WindowIdentity[] }
  | { readonly available: false; readonly reason: string };

export type BackendObservation = {
  readonly window_title: string;
  readonly screenshot_png_base64: string;
  readonly screenshot_sha256: string;
  readonly buttons: readonly ControlIdentity[];
  readonly non_invokable_button_count: number;
};

export type BackendVerifyResult = {
  readonly window_title: string;
  readonly control_name: string;
};

export type BackendInvokeResult =
  | {
      readonly ok: true;
      readonly dispatched: true;
      readonly window_title: string;
      readonly control_name: string;
    }
  | {
      readonly ok: false;
      readonly dispatched: boolean;
      readonly code: ErrorCode;
      readonly message: string;
    };

export type InvokeBackendOptions = {
  // helper가 UIA 탐색·사전 검증을 마치고 실제 Invoke 직전에 멈췄을 때 호출된다.
  // 여기서 실패를 돌려주면 helper에 ABORT를 보내 입력을 전달하지 않는다.
  readonly beforeCommit?: () => Promise<Result<void>> | Result<void>;
};

export interface NativeWindowBackend {
  list(signal?: AbortSignal): Promise<Result<BackendListResult>>;
  observe(
    window: WindowIdentity,
    signal?: AbortSignal,
  ): Promise<Result<BackendObservation>>;
  verify(
    window: WindowIdentity,
    control: ControlIdentity,
    signal?: AbortSignal,
  ): Promise<Result<BackendVerifyResult>>;
  invoke(
    window: WindowIdentity,
    control: ControlIdentity,
    signal?: AbortSignal,
    options?: InvokeBackendOptions,
  ): Promise<BackendInvokeResult>;
}
