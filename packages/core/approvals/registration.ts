// approvals의 core 등록. core가 memory route를 가져간다.
import {
  PERMISSIONS_VIEW_ROUTES,
  toolGateCheck,
  turnRequestDecide,
} from "../../protocol/approvals/mod.ts";

export function createCoreRegistration() {
  return {
    // handler는 wiring이 route 이름으로 붙인다.
    memoryRoutes: [
      turnRequestDecide,
      toolGateCheck,
      ...PERMISSIONS_VIEW_ROUTES,
    ],
  };
}
