// `lophn harness install|uninstall`의 결과 종류다. 명령 표와 그 입력은 `packages/cli`가 아니라 `packages/coding-agent/local`에 있고,
// 여기는 그 명령 표와 harness 설치 code가 같이 쓰는 값만 둔다.

export const HARNESS_INSTALL_OUTCOMES = [
  "installed",
  "unchanged",
  // `dry_run`일 때만 나온다. 놓을 것이 있다는 뜻이다.
  "missing",
  "not_supported",
  "failed",
] as const;
export const HARNESS_UNINSTALL_OUTCOMES = [
  "removed",
  // 지울 우리 항목이 없다.
  "unchanged",
  "not_supported",
  "failed",
] as const;
