import type { Result } from "../../../base/mod.ts";
import type { AcpSurface } from "../../../protocol/acp/mod.ts";

// 올리는 쪽. route의 actor는 agent와 user뿐이다.
export type SurfaceCaller = { kind: "agent"; id: string } | { kind: "user" };

// harness GUI 탭 화면의 surface가 지나는 port다. 그 화면의 판 번호와 답은 ledger 밖이라 handle이 쥔다.
// 접기와 검사는 core(`nextSurface`)가 ledger와 같은 함수로 하고 이 port는 handle 상태를 읽고 넘기기만 한다.
export type GuiSurfaces = {
  /** handle 상태의 그 surface 마지막 판. surface가 없으면 null, 그 탭의 handle이 없으면 undefined다. */
  latest(terminal: string, surfaceId: string): AcpSurface | null | undefined;
  /** 올릴 수 있는 쪽인가: 사람은 늘, agent는 그 탭이 쥔 기록의 agent일 때만이다. */
  allowed(terminal: string, caller: SurfaceCaller): boolean;
  /** 검사를 거친 판을 handle에 `post_surface`로 넘긴다. */
  post(terminal: string, surface: AcpSurface): Promise<Result<void>>;
  /** 탭이 쥔 기록. 없으면 null이다. */
  recordOf(terminal: string): string | null;
  hasImage(terminal: string, path: string): Promise<boolean>;
};
