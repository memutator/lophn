export {
  createNativeWindowManager,
  type InvokeCaller,
  type InvokeOutcome,
  type NativeWindowManager,
  type NativeWindowManagerDeps,
  type SessionEligibility,
} from "./manager.ts";
export type {
  BackendInvokeResult,
  BackendListResult,
  BackendObservation,
  BackendVerifyResult,
  ControlIdentity,
  NativeWindowBackend,
  WindowIdentity,
} from "./types.ts";
export {
  createWindowsNativeBackend,
  type WindowsBackendOptions,
} from "./windows-backend.ts";
