// composer 위 dock: 승인·질문 card 아래, composer 위의 한 자리다. Goal → Todo → Running → Queue card를 같은 규칙으로
// 쌓는다(Running 다음은 Waiting). 내용이 없는 card는 그리지 않고 card가 하나도 없으면 dock도 없다. card 하나만 펼쳐진다(다른 card를 펼치면 앞 card는 접힌다).
// card는 slot `conversation.dock_card`의 항목이다: 내장 card는 등록 하나씩이고 plugin의 값과 component가 priority 순으로 그 사이에 선다.
// plugin card는 펼침 상태(`DockCardId`)에 들지 않는다.
import { t } from "@lophn/i18n";
import { type ComponentProps, type ReactElement, useEffect } from "react";

import type {
  AcpGoal,
  AcpPlan,
  AcpTask,
} from "../../../../protocol/acp/mod.ts";
import { conversationIcons } from "../../icons/mod.ts";
import { usePlaceItems } from "../../plugins/value-place.tsx";
import type { ThreadSubagent } from "../agent-tab-source.ts";
import { FRAME_BUILTIN } from "../frame-slots.ts";
import { useSlotOpenUrl, useSlotSession } from "../slot-session.ts";
import { QueuedMessages } from "../queued/queued-messages.tsx";
import styles from "./composer-dock.module.css";
import { DockCard } from "./dock-card.tsx";
import { GoalCard } from "./goal-card.tsx";
import { TodoCard } from "./plan-card.tsx";
import { RunningCard } from "./running-card.tsx";
import { type DockWait, WaitingCard } from "./waiting-card.tsx";

export type DockCardId = "goal" | "todo" | "running" | "waiting" | "queue";

interface ComposerDockProps {
  /** 펼쳐진 card. 명령(`/goal`, `/subagents`, `/tasks`)이 열 수 있게 부모가 쥔다. */
  open: DockCardId | null;
  onOpenChange: (open: DockCardId | null) => void;
  goal: AcpGoal | null;
  /** capability `goal`. */
  canSetGoal: boolean;
  onSetGoal: (input: { objective: string | null; paused: boolean }) => void;
  plan: AcpPlan | null;
  /** 도는 subagent만. */
  subagents: readonly ThreadSubagent[];
  /** 도는 background task만. */
  tasks: readonly AcpTask[];
  /** capability `stop_child`. */
  canStopChild: boolean;
  /** capability `tasks`. */
  canStopTask: boolean;
  onOpenChild: (child: string) => void;
  onStopChild: (child: string) => void;
  onStopTask: (task: string) => void;
  now: () => number;
  /** 이 session이 걸어 둔 기다림(`lophn wake`, `lophn monitor`). */
  waits: readonly DockWait[];
  onCancelWait: (wait: string) => void;
  queue: ComponentProps<typeof QueuedMessages>;
}

export function ComposerDock(props: ComposerDockProps): ReactElement | null {
  const { open, onOpenChange } = props;
  const toggle = (id: DockCardId) => () =>
    onOpenChange(open === id ? null : id);
  const running = props.subagents.length + props.tasks.length > 0;
  // 내장 card의 그림. 내용이 없는 card는 null이라 서지 않는다.
  const builtin = {
    [FRAME_BUILTIN.goal]:
      props.goal === null ? null : (
        <GoalCard
          key="goal"
          goal={props.goal}
          canSet={props.canSetGoal}
          open={open === "goal"}
          onToggle={toggle("goal")}
          onSet={props.onSetGoal}
        />
      ),
    [FRAME_BUILTIN.todo]:
      props.plan === null || props.plan.entries.length === 0 ? null : (
        <TodoCard
          key="todo"
          plan={props.plan}
          open={open === "todo"}
          onToggle={toggle("todo")}
        />
      ),
    [FRAME_BUILTIN.running]: running ? (
      <RunningCard
        key="running"
        subagents={props.subagents}
        tasks={props.tasks}
        canStopChild={props.canStopChild}
        canStopTask={props.canStopTask}
        now={props.now}
        open={open === "running"}
        onToggle={toggle("running")}
        onOpenChild={props.onOpenChild}
        onStopChild={props.onStopChild}
        onStopTask={props.onStopTask}
      />
    ) : null,
    [FRAME_BUILTIN.waiting]:
      props.waits.length === 0 ? null : (
        <WaitingCard
          key="waiting"
          waits={props.waits}
          open={open === "waiting"}
          onToggle={toggle("waiting")}
          onCancel={props.onCancelWait}
        />
      ),
    [FRAME_BUILTIN.queue]:
      props.queue.items.length + (props.queue.pending ? 1 : 0) === 0 ? null : (
        <DockCard
          key="queue"
          id="queue"
          icon={conversationIcons.request}
          open={open === "queue"}
          onToggle={toggle("queue")}
          summary={t("conversation.label.dock-queued", {
            count: props.queue.items.length + (props.queue.pending ? 1 : 0),
          })}
        >
          <QueuedMessages {...props.queue} />
        </DockCard>
      ),
  };
  const cards = usePlaceItems("dock_card", {
    session: useSlotSession(),
    builtins: builtin,
    onOpenUrl: useSlotOpenUrl(),
  });
  // 펼친 card가 사라지면(도는 일이 끝났다) 다음에 그 card가 다시 생겨도 저절로 펼쳐지지 않게 접는다. plugin card는 펼침에 들지 않는다.
  const shown =
    open !== null &&
    Object.values(builtin).some((card) => card !== null && card.key === open);
  useEffect(() => {
    if (open !== null && !shown) onOpenChange(null);
  }, [open, shown]);
  if (cards.length === 0) return null;
  return (
    <div
      className={styles.dock}
      aria-label={t("conversation.label.dock")}
      data-composer-dock=""
    >
      {cards}
    </div>
  );
}
