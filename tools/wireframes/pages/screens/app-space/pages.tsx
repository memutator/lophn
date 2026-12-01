// 앱 workspace page들. 각 component는 인자 없이 한 상태를 고정해 그린다.
import type { ReactNode } from "react";
import {
  CODE,
  CodingCoachView,
  REPLY,
} from "../../../mock/app-space/coding-coach-view.tsx";
import { OtherMachineAppScene } from "./other-machine.tsx";
import { AppSpace } from "./space.tsx";

// 코치 앱 화면은 앱이 그리는 view만 그린다(lophn 창은 없다). 상태는 ACP 모양의 가짜 값이다.
function CoachFrame({ children }: { children: ReactNode }) {
  return <div style={{ display: "flex", minHeight: 460 }}>{children}</div>;
}

/** 코딩 코치 앱 화면: 코드를 쓰고 [Send for review]를 누르기 전. */
export function CoachIdle() {
  return (
    <CoachFrame>
      <CodingCoachView />
    </CoachFrame>
  );
}

/** session의 turn이 도는 중이다. 보내기는 꺼진다. */
export function CoachWorking() {
  return (
    <CoachFrame>
      <CodingCoachView phase="working" />
    </CoachFrame>
  );
}

/** turn이 끝나 마지막 agent 메시지의 JSON이 꼴 검사를 통과했다. 줄 주석이 textarea 줄 옆에 보인다. */
export function CoachReviewed() {
  return (
    <CoachFrame>
      <CodingCoachView code={CODE} reply={REPLY} />
    </CoachFrame>
  );
}

/** 답이 꼴에 맞지 않아 값이 아닌 오류로 나왔다. */
export function CoachFailed() {
  return (
    <CoachFrame>
      <CodingCoachView phase="failed" />
    </CoachFrame>
  );
}

/** 다른 기계(Home server)의 앱 화면 탭. 머리 줄에 그 기계의 꼬리표가 선다. */
export function AppScreenOtherMachine() {
  return <OtherMachineAppScene offline={false} />;
}

/** 그 기계(Work laptop)가 꺼져 있다. 탭 본문 대신 그 기계의 상태 한 줄이다. */
export function AppScreenOtherMachineOffline() {
  return <OtherMachineAppScene offline />;
}

/** 앱 workspace를 처음 연 모양: 앱 화면 탭 하나, 오른쪽 Logs panel. */
export function AppWorkspaceScreen() {
  return <AppSpace />;
}

/** 앱 화면 탭 머리 줄의 ⋯ 메뉴를 열었다. 맨 위가 Annotate다. */
export function AppWorkspaceMenu() {
  return <AppSpace menu />;
}

/** 탭 줄 끝의 + 메뉴를 열었다. 앱 화면 항목과 Agents(이 앱 workspace의 Agents 관리 탭) 항목이 있다. */
export function AppWorkspaceNewTabMenu() {
  return <AppSpace newTab />;
}

/** 그 앱에 preview가 돌고 있다. 앱 화면 탭 머리 줄에 [Preview]가 선다. */
export function PreviewButton() {
  return <AppSpace preview="button" />;
}

/** [Preview]를 눌러 연 preview 탭. 위 안내 줄과 [Stop], 아래가 앱 view 자리다. */
export function PreviewTab() {
  return <AppSpace preview="tab" />;
}

/** preview 탭 안내 줄에서 등록한 기기(iPhone 15)를 골랐다. view가 그 크기의 폰 테두리 안에 선다. Desktop을 고르면 풀린다. */
export function PreviewDevice() {
  return <AppSpace preview="device" />;
}

/** preview 탭의 기기 관리 단추를 눌러 등록한 기기를 고치고 더하는 창을 연 모양. */
export function PreviewDevicesManage() {
  return <AppSpace preview="manage-devices" />;
}

/** preview 탭에서 [Stop]을 누른 뒤. */
export function PreviewStopped() {
  return <AppSpace preview="stopped" />;
}

/** 앱 화면과 그 앱 workspace의 lophn session을 붙인 group. 오른쪽 sidebar는 접었다. */
export function AppWorkspaceSplit() {
  return <AppSpace layout="split" rightClosed />;
}

/** 앱 화면 탭과 session 탭이 따로 선 모양. session 탭을 골랐다. */
export function AppWorkspaceSession() {
  return <AppSpace layout="session" />;
}

/** Logs. agent run은 아래에 그 run이 연 session이 있고 tool run은 session 줄이 없다. job이 연 run(agent run 하나와 tool run 하나)은 이름 자리에 job 제목이 오고 둘째 줄에 agent 또는 tool 이름이 온다. 다른 앱과 lophn의 run은 없다. */
export function RunsList() {
  return <AppSpace runs="list" />;
}

export function RunsEmpty() {
  return <AppSpace runs="empty" />;
}

export function VersionApplied() {
  return <AppSpace ops="version" />;
}

export function VersionApplying() {
  return <AppSpace ops="version" version="applying" />;
}

export function VersionFailed() {
  return <AppSpace ops="version" version="failed" />;
}

export function RunRunning() {
  return <AppSpace ops="general" run="running" />;
}

export function RunStopped() {
  return <AppSpace ops="general" run="stopped" />;
}

export function RunHalted() {
  return <AppSpace ops="general" run="halted" />;
}

export function MachinesWaiting() {
  return <AppSpace ops="general" machines="waiting" />;
}

export function AccessGrants() {
  return <AppSpace ops="access" />;
}

export function AccessRevoking() {
  return <AppSpace ops="access" revoking={["secret", "reserve"]} />;
}

export function AccessSecrets() {
  return <AppSpace ops="access" secrets="plain" />;
}

export function AccessOAuthSetup() {
  return <AppSpace ops="access" secrets="oauth-setup" />;
}

export function AccessOAuthReady() {
  return <AppSpace ops="access" secrets="oauth-ready" />;
}

export function AccessOAuthWaiting() {
  return <AppSpace ops="access" secrets="oauth-waiting" />;
}

export function AccessOAuthSignedIn() {
  return <AppSpace ops="access" secrets="oauth-signed-in" />;
}

export function AccessOAuthFailed() {
  return <AppSpace ops="access" secrets="oauth-failed" />;
}

export function ActivityLog() {
  return <AppSpace ops="activity" activity={{ open: "i-20" }} />;
}

export function RewindConfirm() {
  return <AppSpace ops="activity" activity={{ rewind: "confirm" }} />;
}

export function RewindRunning() {
  return <AppSpace ops="activity" activity={{ rewind: "running" }} />;
}

export function RewindDone() {
  return <AppSpace ops="activity" activity={{ rewind: "done" }} />;
}

export function RewindConflict() {
  return <AppSpace ops="activity" activity={{ rewind: "conflict" }} />;
}

export function AnnotatePicking() {
  return (
    <AppSpace
      annotate={{
        items: [],
        marks: {
          picked: {
            ship: { n: 1, memo: "Ask which carrier before it ships." },
          },
          hover: { id: "total", label: "cell · $41.99" },
          area: { left: 1.5, top: 7.8, width: 64.5, height: 9.5 },
        },
      }}
    />
  );
}

export function AnnotateList() {
  return (
    <AppSpace
      annotate={{
        marks: {
          picked: {
            ship: { n: 1 },
            total: { n: 2 },
          },
          area: { left: 1.5, top: 7.8, width: 64.5, height: 9.5, n: 3 },
        },
        items: [
          {
            n: 1,
            target: "Button · Mark shipped (order #1042)",
            memo: "Ask which carrier before it ships.",
          },
          {
            n: 2,
            target: "Cell · $41.99 (order #1042)",
            memo: "Should be 42.00 with the 10% discount.",
          },
          {
            n: 3,
            target: "Area · the three summary tiles",
            memo: "Add yesterday's numbers under each one.",
          },
        ],
      }}
    />
  );
}
