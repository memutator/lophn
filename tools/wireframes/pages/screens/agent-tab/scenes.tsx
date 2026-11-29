// Agent 탭의 새 설계 화면들. 모두 동작하는 ProjectApp 위에 고정 상태로 놓고, 탭 본문은 renderer의 AgentView가 장면(fake
// source)으로 그린다. 한 화면은 한 상태다: 보내기, 보낸 쪽 chip, call 블록, 질문 카드, 허락 카드, rewind, 권한.

import type { ChatInit } from "../../../mock/agents-data.ts";
import { click, find, type, useDrive } from "../../../mock/drive.ts";
import { documentTab } from "../../../mock/phroner-data.ts";
import { ProjectApp } from "../project-app.tsx";
import type { TabSpec } from "../project-window.tsx";

const DOC = documentTab("eval/experiments/exp-008-query-tools.md");
const SIDEBAR = { foldersClosed: true } as const;

/** 장면 하나(`sub`)를 Agent 탭으로 놓는다. */
function Scene({ sub, chat }: { sub: string; chat?: ChatInit }) {
  const tab: TabSpec = {
    key: `scene:${sub}`,
    kind: "agent",
    title: "Week 41 summary · lophn",
    sub,
    ...(chat === undefined ? {} : { chat }),
  };
  return (
    <ProjectApp
      sidebar={SIDEBAR}
      panes={[{ tabs: [DOC, tab], selected: tab.key }]}
    />
  );
}

/** 대화와 보내기: 일하는 중에 steer로 보낸 메시지에는 steer 표시가 붙고, 시각 블록은 앱 카드뿐이다. */
export const ConversationScene = () => <Scene sub="working" />;
/** 일하는 중에 보낸 메시지가 composer 위에 "다음 turn" 줄로 쌓인다. 줄 오른쪽 끝의 [Send now]를 누르면 도는 turn에 steer로 들어간다. */
export const QueuedMessageScene = () => <Scene sub="queued" />;
/** 줄의 글을 눌러 그 자리에서 고치는 상태. Enter 저장, Esc 취소다. */
export function QueuedEditScene() {
  useDrive(async () => {
    await click("button", /Edit message: Also add/);
    await find("textarea", /Edit message:/);
  });
  return <Scene sub="queued" />;
}
/** model을 바꾼 뒤 provider가 요청을 거절한 모습. 어떤 오류인지와 [Retry]가 대화 안에 남는다. */
export const RequestErrorScene = () => <Scene sub="request-error" />;
/** 받은 메시지의 보낸 쪽 chip 셋(program의 reaction, 다른 agent, coding agent). 마지막 chip은 눌러서 panel을 열었다. */
export const SenderChipsScene = () => <Scene sub="sender-chips" />;
/** 다른 컴퓨터의 coordinator가 `spawn --on`으로 연 팀원 session(도는 컴퓨터 쪽). 첫 메시지 chip이 "Team member · from"이다. */
export const MemberOpenedScene = () => <Scene sub="member-opened" />;
/** 보낸 session의 call 블록: message, 답을 기다리는 spawn, 취소한 call. */
export const CallOpenScene = () => <Scene sub="call-open" />;
export const CallRemoteScene = () => <Scene sub="call-remote" />;
/** call이 끝난 모습 둘. 답과 실패는 블록이 아니라 그 call에 이어지는 새 메시지로 보인다. */
export const CallRepliesScene = () => <Scene sub="call-replies" />;
/** 도는 편집과 call. 종류가 시작 때부터 있어 일반 tool 줄이 아닌 편집 카드("Editing")와 call 블록으로 보인다. */
export const ToolRunningScene = () => <Scene sub="tool-running" />;
/** 실패·거절한 편집과 call. 편집 카드와 call 블록 그대로 두고 Failed·Denied 표시만 붙는다. */
export const ToolFailedScene = () => <Scene sub="tool-failed" />;
/** 질문 카드: header, 선택지 2~4개(label과 description), multiSelect, 늘 붙는 Other. 기한도 Skip도 없다. */
export const QuestionScene = () => <Scene sub="question" />;
/** 답한 뒤: 카드가 대화 안의 접힌 요약이 되고 일이 이어진다. */
export const QuestionAnsweredScene = () => <Scene sub="question-answered" />;
/** 기다리는 중 내가 그냥 메시지를 보낸 뒤: 카드가 "Ended by your message"로 접힌다. */
export const QuestionEndedScene = () => <Scene sub="question-ended" />;
/** 허락 카드(shell 명령): 명령이 그대로 보이고 선택지는 한 번, 항상(더할 규칙을 보인다), 거절이다. */
export const ApprovalScene = () => <Scene sub="approval" />;
/** [Deny]를 누른 모습: 이유를 적는 칸이 열린다. 적지 않고 보내도 된다. */
export const ApprovalDenyScene = () => <Scene sub="approval-deny" />;
/** 결정 뒤 대화에 남는 줄 넷: 한 번 허락, 항상 허락, 거절, 일이 끝나 취소된 것을 구별한다. */
export const ApprovalStatesScene = () => <Scene sub="approval-states" />;
/** skip을 켠 session. composer 아래 줄의 권한 단추가 Skip permissions로 바뀌고 경고색이다. */
export const SkipScene = () => <Scene sub="skip" />;
/** 창을 86% 쓴 session. composer 아래 줄의 사용량과 /status 막대가 warning 색이고 사용량의 %가 경고색이다. */
export const ContextWarningScene = () => (
  <Scene
    sub="working"
    chat={{
      status: { context: { tokens: 172_000, limit: 200_000, parts: [] } },
    }}
  />
);
/** 창을 94% 쓴 session. 푸터와 /status 막대가 error 색이다. */
export const ContextFullScene = () => (
  <Scene
    sub="working"
    chat={{
      status: {
        context: { tokens: 188_000, limit: 200_000, parts: [] },
        costs: [{ kind: "estimated", currency: "USD", amount: "0.42" }],
      },
    }}
  />
);
/** rewind: 내 메시지에서 그 시점으로 되돌리는 dialog가 대화 위에 뜬다(뒤의 대화가 보인다). 앱은 앱마다 고른다. */
export const RewindScene = () => <Scene sub="rewind" />;
/** `/permissions`: 그 agent에 할당한 앱과 앱마다 뺀 tool, MCP server는 설정한 곳을 가리키는 한 줄. */
export const PermissionsScene = () => (
  <Scene sub="working" chat={{ view: "permissions" }} />
);
/** `/status`: composer 위에 뜨는 panel. session id, model, 계정, 창을 쓴 만큼, 이 session의 token과 금액. */
export const StatusScene = () => (
  <Scene sub="working" chat={{ view: "status" }} />
);
/** 금액이 있는 `/status`: 구독이 아닌 연결이라 composer 아래 줄 사용량과 panel의 Cost가 `$2.06`처럼 보인다. */
export const StatusCostScene = () => (
  <Scene
    sub="working"
    chat={{
      view: "status",
      status: {
        context: { tokens: 142_000, limit: 1_000_000, parts: [] },
        input_tokens: 1_280_400,
        cache_read_tokens: 2_160_000,
        output_tokens: 34_200,
        costs: [{ kind: "estimated", currency: "USD", amount: "2.064708" }],
      },
    }}
  />
);
/** composer 아래 줄 오른쪽 끝 사용량을 눌러 `/status` panel을 연 모습. 창을 94% 써서 푸터와 막대가 위험색이다. */
export const StatusFromFooterScene = () => <Scene sub="status-footer" />;
/** composer 안에서 Ctrl/Cmd+Shift+M을 눌러 model picker를 연 모습. */
export const ModelShortcutScene = () => <Scene sub="model-shortcut" />;
/** 편집 카드를 펼친 모습: 바뀐 줄을 unified diff로 보이고 길면 [Show all]로 펼친다. */
export const EditDiffScene = () => <Scene sub="edit-diff" />;
/** header의 단계 상세 menu에서 Everything을 고른 모습. 모든 tool 묶음이 펼쳐진다. */
export const DetailScene = () => <Scene sub="steps-detail" />;
/** Ctrl+F로 연 대화 안 찾기 줄. 일치 수와 이전·다음·닫기 단추가 있다. */
export const FindScene = () => <Scene sub="find" />;
/** session 검색이 제목뿐 아니라 메시지 글에서도 찾은 모습. session 묶음마다 한 줄 snippet이 보인다. */
export const SessionSearchScene = () => <Scene sub="session-search" />;
/** Messages 보기: tool 줄과 reasoning을 숨기는 대신 일하는 중 줄이 지금 하는 일을 말한다. */
export const WorkingMessagesScene = () => <Scene sub="working-messages" />;
/** harness CLI의 session: 머리에 session 목록이 없고, mode 셋·CLI 명령과 composer 위 dock(goal·todo·도는 일·줄 선 메시지)이 같은 화면에 있다. */
export const HarnessScene = () => <Scene sub="harness" />;
/** harness의 mode 단추를 눌러 연 menu. 모양은 lophn의 Ask·Skip과 같고 mode 이름과 수만 source가 정한다. */
export function HarnessModeScene() {
  useDrive(async () => {
    await click("[data-composer-skip]");
  });
  return <Scene sub="harness" />;
}
/** 승인 카드의 세 범위: Allow once, Allow for this session, Always allow(영구 규칙 pattern을 보인다). file 바꾸기는 path와 종류, 줄 수로 쓴다. */
export const ApprovalScopesScene = () => <Scene sub="approval-scopes" />;
/** 입력칸에 "/con"을 친 명령 메뉴: 묶음 머리 글 없이 순위대로 한 목록이다. 이름이 맞은 `/context`가 위이고 설명에만 맞은 `/compact`는 아래이며 줄 끝에 출처 배지가 붙는다. */
export const CommandsRankedScene = () => (
  <Scene sub="report" chat={{ slash: "/con" }} />
);
/** 사람이 `!`로 돌린 shell 줄 둘: 출력을 펼쳐 둔 줄(exit 0)과 exit code가 0이 아닌 줄. 오른쪽 사람 줄 자리에 서고 agent 이름도 Worked for도 없다. */
export const ShellRunScene = () => <Scene sub="shell" />;
/** composer에 `!ls -la`를 친 shell mode: 경고색 테두리, mono 글, Shell chip, hint 줄. */
export function ShellModeScene() {
  useDrive(async () => {
    await type("[data-composer-input]", "!ls -la");
  });
  return <Scene sub="shell" />;
}
/** lophn의 `run_shell`은 명령이 끝나야 답하므로, 보낸 뒤 item이 올 때까지 도는 줄(Running)이 thread 끝에 선다. */
export function ShellPendingScene() {
  useDrive(async () => {
    await type("[data-composer-input]", "!sleep 30");
    await click("[data-composer-action=send]");
  });
  return <Scene sub="shell" />;
}
/** 아직 session이 없는 새 탭에서 project chip을 눌러 연 기계 menu. 같은 project가 있는 기계가 이 컴퓨터부터 나오고 꺼진 기계는 이유와 함께 흐리다. */
export const MachineMenuScene = () => <Scene sub="new-machine-open" />;
/** 같은 project가 여러 기계에 있는 새 탭의 chip. 이름 옆에 기계 꼬리표가 붙고 누르면 기계를 고른다. */
export const MachineChipScene = () => <Scene sub="new-machine" />;
/** agent가 올린 화면. 답한 판(deploy)은 단추가 잠겨 있고, 고친 화면(env-check)은 판 1이 접힌 기록이며 판 2의 단추가 살아 있다. */
export const SurfaceScene = () => <Scene sub="surface" />;
/** 살아 있는 판 2의 [Sync]를 누른 뒤: 사람 메시지가 단추 이름과 값을 담은 한 줄로 서고 그 판도 잠긴다. */
export function SurfaceAnsweredScene() {
  useDrive(async () => {
    await click("[data-surface=env-check] button", /^Sync$/);
  });
  return <Scene sub="surface" />;
}
