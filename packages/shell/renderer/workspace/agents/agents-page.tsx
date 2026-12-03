// Agents 탭의 본문 전체. 목록(AgentsTab)과 같은 탭 안에서 여는 editor(AgentEditor)를 source에 잇고, 위쪽 ← →로 목록과
// 이 탭에서 연 agent들 사이를 오간다(브라우저처럼). ← →는 card 머리 줄에 올리고, card 밖에서만 스스로 그린다. 읽기와 설정 바꾸기는 여기서 쥐고, 바꾸지 못했다는 알림은 탭 위쪽 toast다.
// 이동 기록과 저장하지 않은 편집은 창이 쥔 탭 상태(`AgentsTabs`)에 있어서 다른 탭에 다녀와도 남는다.
// 목록과 workspace 층은 core의 변경 알림으로 다시 읽는다: 이 탭의 쓰기도, 다른 창이나 CLI의 쓰기도 같은 길로 온다.

import { t } from "@lophn/i18n";
import { ErrorState, Skeleton, useDelayedLoading } from "@lophn/ui/feedback";
import { Toast } from "@lophn/ui/overlay";
import { IconButton } from "@lophn/ui/primitives";
import { type ReactElement, useEffect, useRef, useState } from "react";

import type { CleanUpMode } from "../../../../protocol/base/follow-ups.ts";
import type { ModelChoice } from "../../../../protocol/lophn-agent/models.ts";
import { useCommands } from "../../commands/react.tsx";
import { useFollowedRead } from "../../desktop/connection/core-read.ts";
import { commonIcons } from "../../icons/mod.ts";
import { useCardHead } from "../../parts/card-head/card-head.tsx";
import { useSkillCatalog } from "../../parts/skills/catalog.ts";
import { useOpenHandoffSession } from "../../shell/cascade-delete-confirm.tsx";
import styles from "./agents-tab.module.css";
import { AgentsTab } from "./agents-tab.tsx";
import { codingFaceOf } from "./coding-face.ts";
import { DeleteAgentDialog } from "./delete-agent-dialog.tsx";
import { AgentEditor } from "./editor/agent-editor.tsx";
import type { Ready } from "./editor/editor-model.ts";
import type { AgentListRow, AgentsSource } from "./source.ts";
import type { McpRow, McpSecret } from "./views.ts";
import {
  AgentsTabs,
  agentOfPlace,
  back,
  canBack,
  canForward,
  type Face,
  forget,
  forward,
  type History,
  here,
  LIST,
  open,
  type Place,
  replace,
  samePlace,
  startHistory,
} from "./tab-state.ts";
import { useAgentModels } from "./use-agent-models.ts";

interface AgentsPageProps {
  /** 이 탭의 workspace 열쇠: "home", project id, 앱 id. */
  workspace: string;
  workspaceName: string;
  source: AgentsSource;
  /** 이 탭의 key. 이동 기록과 편집이 이 key로 `tabs`에 남는다. */
  tabKey: string;
  tabs: AgentsTabs;
  /** 탭이 열어 둔 agent를 가리키는 값(layout에 남은 것). 이 창이 기록을 처음 만들 때의 시작점이다. */
  agent: string | null;
  /** 열어 둔 agent가 바뀌었다(탭 필드로 저장한다). null이면 목록이거나 저장 전의 새 agent다. */
  onAgent: (assignment: string | null) => void;
  /** 저장하지 않은 편집을 두고 떠나도 되는지 묻는다. 버리고 가겠다고 하면 true다. */
  askLeave: (name: string) => Promise<boolean>;
  /** Skills·MCP servers의 [Add …]. 등록 form은 Settings가 갖고 있다. */
  onAddExtension: () => void;
}

const placeKey = (place: Place): string =>
  place.kind === "list"
    ? "list"
    : place.kind === "agent"
      ? place.agent
      : `new:${place.n}`;

export function AgentsPage(props: AgentsPageProps): ReactElement {
  const { workspace, source, tabKey, tabs } = props;
  const [history, setHistory] = useState<History>(
    () => tabs.get(tabKey)?.history ?? startHistory(props.agent),
  );
  const latest = useRef(history);
  latest.current = history;
  const place = here(history);
  const agent = agentOfPlace(place);
  // agent 목록, 지침 파일, memory 항목, model, skill, MCP와 그 로그인을 엮는 source 읽기라 route 하나로 끝나지 않는다.
  // 이름은 그 읽기가 닿는 것 모두다(Home 목록의 workspace 이름과 앱 source 연결은 projects·apps).
  const { loaded: overview, reload } = useFollowedRead(
    () => source.overview(workspace),
    [
      "agents",
      "models",
      "settings",
      "extension_settings",
      "secrets",
      "projects",
      "apps",
      "memory_entries",
    ],
    workspace,
  );
  const models = useAgentModels(source);
  const skillCatalog = useSkillCatalog();
  const [failed, setFailed] = useState(false);
  const [signingInMcp, setSigningInMcp] = useState<readonly string[]>([]);
  const [deleting, setDeleting] = useState<{
    row: AgentListRow;
    hash: string;
    busy: boolean;
    failed?: boolean;
  } | null>(null);
  const openHandoff = useOpenHandoffSession();
  const askDelete = (row: AgentListRow) => {
    if (row.definitionHash === undefined) return;
    setDeleting({ row, hash: row.definitionHash, busy: false });
  };
  const confirmDelete = async (cleanUp: CleanUpMode) => {
    if (deleting === null || deleting.busy) return;
    setDeleting({ ...deleting, busy: true });
    const result = await source.deleteAgent(
      deleting.row.workspace?.id ?? workspace,
      deleting.row.assignment,
      deleting.hash,
      cleanUp,
    );
    if (!result.ok) {
      setDeleting({ ...deleting, busy: false, failed: true });
      return;
    }
    setDeleting(null);
    go(
      forget(latest.current, { kind: "agent", agent: deleting.row.assignment }),
    );
    reload();
    openHandoff(result.value?.handoff_session);
  };
  const root = useRef<HTMLDivElement>(null);
  const showLoading = useDelayedLoading(overview.state === "loading");

  // 열린 agent나 목록으로 가면 키(Ctrl+S, Alt+←)가 이 탭에서 닿도록 focus를 이 탭에 둔다. 다른 곳에 있던 focus는 뺏지 않는다.
  useEffect(() => {
    if (document.activeElement === document.body) {
      root.current?.focus({ preventScroll: true });
    }
  }, [placeKey(place)]);

  // 자리를 옮긴다. 옮기면 그 자리의 editor가 새로 열리므로 저장하지 않은 편집은 여기서 끝난다.
  const go = (next: History, face: Face | null = null) => {
    setHistory(next);
    tabs.set(tabKey, { history: next, draft: null, face });
    props.onAgent(agentOfPlace(here(next)));
  };

  // 편집이 남았으면 버려도 되는지 먼저 묻는다.
  const guarded = (move: () => void) => {
    if (!tabs.isDirty(tabKey)) {
      move();
      return;
    }
    void props
      .askLeave(tabs.faceOf(tabKey)?.name ?? "")
      .then((leave) => leave && move());
  };

  const goBack = () => guarded(() => go(back(latest.current)));
  const goForward = () => guarded(() => go(forward(latest.current)));
  // 머리 줄 spec은 기록이 바뀔 때만 다시 올리므로, 단추는 ref로 지금 render의 이동을 부른다.
  const moves = useRef({ goBack, goForward });
  moves.current = { goBack, goForward };
  const inCard = useCardHead(
    {
      nav: {
        canBack: canBack(history),
        canForward: canForward(history),
        onBack: () => moves.current.goBack(),
        onForward: () => moves.current.goForward(),
      },
    },
    [canBack(history), canForward(history)],
  );
  useCommands({ "agents.back": goBack }, { when: () => canBack(history) });
  useCommands(
    { "agents.forward": goForward },
    { when: () => canForward(history) },
  );

  const openAgent = (assignment: string) => {
    const row =
      overview.state === "ready"
        ? overview.value.agents.find((one) => one.assignment === assignment)
        : undefined;
    go(
      open(latest.current, { kind: "agent", agent: assignment }),
      row === undefined
        ? null
        : {
            name: row.name,
            avatar:
              (row.avatar.kind === "character"
                ? codingFaceOf(assignment, row.runtime)
                : codingFaceOf(assignment)) ??
              (row.avatar.kind === "character"
                ? row.avatar
                : {
                    kind: "image",
                    src: source.imageSrc(
                      row.workspace?.id ?? workspace,
                      assignment,
                      row.avatar.image,
                    ),
                  }),
          },
    );
  };
  // from이 있으면 그 agent를 본뜬 새 agent(복제)다. preset이 참이면 Coding Preset 시트로 바로 연다.
  const newAgent = (from?: string, preset?: boolean) => {
    const news = latest.current.places.flatMap((one) =>
      one.kind === "new" ? [one.n] : [],
    );
    go(
      open(latest.current, {
        kind: "new",
        n: Math.max(0, ...news) + 1,
        ...(from === undefined ? {} : { from }),
        ...(preset ? { preset: true } : {}),
      }),
    );
  };
  // [Cancel]은 이 편집을 버리겠다는 뜻이라 묻지 않는다.
  const toList = () => go(open(latest.current, LIST));
  // 지웠거나 이미 없어진 agent는 기록에서 빼고 목록으로 간다.
  const gone = () => {
    const current = here(latest.current);
    go(open(forget(latest.current, current), LIST));
  };
  const saved = (assignment: string) =>
    go(replace(latest.current, { kind: "agent", agent: assignment }));

  const body = (): ReactElement => {
    // Home 목록에서 연 범위 agent는 그 agent의 workspace로 연다(탭에는 agent id만 남아 목록에서 찾는다).
    const home = workspace === "home";
    // 복제는 원래 agent의 workspace에서 읽고 만든다(Home 목록의 범위 agent).
    const from = place.kind === "new" ? place.from : undefined;
    const opened = agent ?? from;
    if (home && opened !== undefined && overview.state === "loading") {
      return (
        <div className={styles.fill} data-agents-page="loading">
          {showLoading ? <Skeleton shape="line" lines={6} /> : null}
        </div>
      );
    }
    if (place.kind !== "list") {
      const rows = overview.state === "ready" ? overview.value.agents : [];
      const own =
        home && opened !== undefined
          ? rows.find((row) => row.assignment === opened)
          : undefined;
      const draft = tabs.get(tabKey)?.draft;
      const restore: Ready | null =
        draft !== null && draft !== undefined && samePlace(draft.place, place)
          ? draft.ready
          : null;
      return (
        <AgentEditor
          key={placeKey(place)}
          source={source}
          workspace={own?.workspace?.id ?? workspace}
          workspaceName={own?.workspaceName ?? props.workspaceName}
          agent={agent}
          initialKind={
            place.kind === "new" && place.preset ? "coding" : "lophn"
          }
          copyOf={from ?? null}
          takenHandles={rows.map((row) => row.handle)}
          restore={restore}
          onState={({ ready, dirty, face }) =>
            tabs.set(tabKey, {
              history: latest.current,
              draft: dirty ? { place, ready } : null,
              face,
            })
          }
          onDone={toList}
          onGone={gone}
          onSaved={saved}
          onDuplicate={
            agent === null ? undefined : () => guarded(() => newAgent(agent))
          }
        />
      );
    }

    if (overview.state === "loading") {
      return (
        <div className={styles.fill} data-agents-page="loading">
          {showLoading ? <Skeleton shape="line" lines={6} /> : null}
        </div>
      );
    }
    if (overview.state === "failed") {
      return (
        <div className={styles.fill} data-agents-page="failed">
          <ErrorState
            target={t("project-workspace.label.agents-target")}
            onRetry={reload}
          />
        </div>
      );
    }

    // 설정을 바꾸는 명령 하나. 실패하면 바뀌지 않았다고 알린다. 바뀐 값은 변경 알림으로 다시 읽는다.
    const change = (run: () => Promise<{ ok: boolean }>) => {
      void run().then((result) => setFailed(!result.ok));
    };

    return (
      <>
        {failed ? (
          <div className={styles.toastSlot}>
            <Toast
              tone="error"
              title={t("agents.title.change-failed")}
              body={t("project-workspace.notice.agents-change-failed")}
              onClose={() => setFailed(false)}
            />
          </div>
        ) : null}
        {deleting === null ? null : (
          <DeleteAgentDialog
            agentId={deleting.row.assignment}
            name={deleting.row.name}
            busy={deleting.busy}
            failed={deleting.failed}
            onCancel={() => setDeleting(null)}
            onConfirm={(cleanUp) => void confirmDelete(cleanUp)}
          />
        )}
        <AgentsTab
          workspace={workspace}
          workspaceName={props.workspaceName}
          overview={overview.value}
          models={models}
          source={source}
          imageSrc={(assignment, image) =>
            source.imageSrc(workspace, assignment, image)
          }
          onOpenAgent={openAgent}
          onNewAgent={() => newAgent()}
          onNewCodingPreset={() => newAgent(undefined, true)}
          onDuplicateAgent={(assignment) => newAgent(assignment)}
          onDeleteAgent={askDelete}
          instructions={{
            read: () => source.readInstructions(workspace),
            write: (text, hash) =>
              source.writeInstructions(workspace, text, hash),
          }}
          memory={{
            add: (text) =>
              source.addMemory({ kind: "workspace", workspace }, text),
            update: (entry, text) =>
              source.updateMemory(
                { kind: "workspace", workspace },
                entry,
                text,
              ),
            remove: (entry) =>
              source.removeMemory({ kind: "workspace", workspace }, entry),
          }}
          onWorkspaceModel={(choice: ModelChoice | null) =>
            change(() => source.setWorkspaceModel(workspace, choice))
          }
          onToggleSkill={(name, on) =>
            change(() => source.setSkill(workspace, name, on))
          }
          onAddSkill={props.onAddExtension}
          catalog={skillCatalog}
          onDeployedChange={(next) =>
            change(() => source.setDeployed(workspace, next))
          }
          onToggleMcp={(name, on) =>
            change(() => source.setMcp(workspace, name, on))
          }
          onAddWorkspaceServer={(server) =>
            change(() => source.addWorkspaceMcp(workspace, server))
          }
          onSetWorkspaceMcpTrust={(name, trust) =>
            change(() => source.setWorkspaceMcpTrust(workspace, name, trust))
          }
          signingInMcp={signingInMcp}
          onSignInMcp={(row: McpRow) => {
            if (row.login === undefined || signingInMcp.includes(row.name)) {
              return;
            }
            setSigningInMcp((was) => [...was, row.name]);
            void source.signInMcp(row.name, row.login).then((result) => {
              setSigningInMcp((was) => was.filter((one) => one !== row.name));
              if (!result.ok) setFailed(true);
              reload();
            });
          }}
          onCancelMcpSignIn={(row: McpRow) => {
            void source
              .cancelMcpSignIn(row.name, {
                workspace: row.login?.workspace ?? null,
                agent: row.login?.agent ?? null,
              })
              .then(() => {
                setSigningInMcp((was) => was.filter((one) => one !== row.name));
                reload();
              });
          }}
          onSetMcpSecret={(row: McpRow, secret: McpSecret) => {
            void source.enterMcpSecret(secret.name, row.name);
          }}
        />
      </>
    );
  };

  return (
    <div
      ref={root}
      className={styles.shell}
      tabIndex={-1}
      data-key-context="agentsTab"
      // 마우스의 뒤로·앞으로 단추(3·4).
      onMouseUp={(event) => {
        if (event.button !== 3 && event.button !== 4) return;
        event.preventDefault();
        if (event.button === 3) goBack();
        else goForward();
      }}
    >
      {inCard ? null : (
        <div className={styles.nav}>
          <IconButton
            icon={commonIcons.back}
            label={t("agents.label.nav-back")}
            size="sm"
            variant="ghost"
            disabled={!canBack(history)}
            onClick={goBack}
          />
          <IconButton
            icon={commonIcons.forward}
            label={t("agents.label.nav-forward")}
            size="sm"
            variant="ghost"
            disabled={!canForward(history)}
            onClick={goForward}
          />
        </div>
      )}
      {/* editor는 머리를 scroll 밖에 두려고 scroll을 스스로 맡는다. */}
      <div
        className={styles.scroll}
        data-own-scroll={place.kind === "list" ? undefined : ""}
      >
        {body()}
      </div>
    </div>
  );
}
