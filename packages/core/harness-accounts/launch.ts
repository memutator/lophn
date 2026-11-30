import type { Result } from "../../base/mod.ts";

// 다른 wiring(터미널, harness 실행, handoff 탭)이 lophn이 띄우는 CLI의 env를 정할 때 쓴다.
export type HarnessAccountLaunch = {
  // 그 harness의 active 계정(없으면 null, 사람의 기본 로그인).
  active(runtime: string): string | null;
  // 계정 지정 값을 그 harness의 계정 id로 푼다(`default`는 null).
  resolve(runtime: string, ref: string): Result<string | null>;
  // 그 계정이 레지스트리에 있나. 계정이 null(사람의 기본 로그인)이면 늘 true다. 고정한 계정이 지워졌으면 부르는 쪽이 띄우지 않는다
  // (사람의 기본 계정으로 조용히 넘어가지 않는다).
  known(runtime: string, account: string | null): boolean;
  // 그 계정으로 띄울 env다. 기본 로그인이거나 계정을 둘 수 없는 harness는 빈 env다. 지워진 계정의 폴더도 가리키므로 부르는 쪽이
  // `known`으로 먼저 본다.
  envOf(runtime: string, account: string | null): Record<string, string>;
  // 띄우기 직전에 기본 폴더에 새로 생긴 skill·설정을 계정 폴더에 잇는다. 실패해도 띄우기는 막지 않는다.
  prepare(runtime: string, account: string | null): Promise<void>;
  // 터미널 탭 하나가 쓰는 계정이다(그 탭의 shell과 GUI가 띄우는 CLI, 그 탭의 팀원 session). 탭을 열 때 정한다. core 메모리에만 있다.
  bindTerminal(terminal: string, runtime: string, account: string | null): void;
  terminalAccount(
    terminal: string,
  ): { runtime: string; account: string | null } | null;
};
