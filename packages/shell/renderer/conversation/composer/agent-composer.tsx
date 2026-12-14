// Agent 탭의 composer. 입력칸은 CodeMirror(`MentionInput`)이고 `@`·`+`·끌어 놓기로 붙일 것을 글 속 칩으로 넣는다.
// 입력칸 안 아래 줄에 [+], model 단추(option 축 effort·speed는 그 menu 안), mode 하나(묻기/skip 같은),
// 동작 단추(도는 중이면 멈추기 ■가 보내기/줄 서기/steer 옆에 유지된다)가 있다. 입력칸 밖 아래 줄에는 project(또는 앱) 표시가 왼쪽에,
// 사용량(`usage`)이 오른쪽 끝에 있다(plugin의 상태 항목이 그 옆에 선다). 그림 첨부만 입력칸 안 글 위에 선다.

import { t } from "@lophn/i18n";
import { Popover, PopoverRow, Tooltip } from "@lophn/ui/overlay";
import { Button, Icon, IconButton } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  type ChangeEvent,
  type ClipboardEvent,
  type CompositionEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AcpCapabilities,
  AcpChoice,
  AcpSessionMeta,
  AcpToggle,
} from "../../../../protocol/acp/mod.ts";
import type { NativeWindowSummary } from "../../../../protocol/lophn-agent/native-windows.ts";
import {
  ATTACHMENT_DRAG_TYPE,
  type AttachmentDragItem,
  readAttachmentDrag,
} from "../../../../protocol/plugins/attachments.ts";
import type { PluginIcon } from "../../../../protocol/plugins/slots.ts";
import type { ChatRunningSend } from "../../desktop/settings/shell/source.ts";
import {
  actionIcons,
  commonIcons,
  conversationIcons,
  workspaceIcons,
} from "../../icons/mod.ts";
import { PATH_DRAG_TYPE } from "../../path-drag.ts";
import { usePlaceItems } from "../../plugins/value-place.tsx";
import type {
  AgentTabSource,
  Delivery,
  NativeWindowSource,
} from "../agent-tab-source.ts";
import { runningSendDelivery } from "../agent-view-model.ts";
import {
  type Attachment,
  attachmentsOf,
  withAttachments,
} from "../attachments.ts";
import type { Draft } from "../drafts.ts";
import { FRAME_BUILTIN } from "../frame-slots.ts";
import { ContentPreview } from "../mentions/content-preview.tsx";
import { useMentionSources } from "../mentions/registry.ts";
import {
  resolveMentionChoice,
  resolveMentionError,
} from "../mentions/selection.ts";
import type {
  MentionContent,
  MentionSourceContext,
} from "../mentions/source.ts";
import { ManageModelsContext } from "../model-picker/manage-context.ts";
import { ModelPicker } from "../model-picker/model-picker.tsx";
import type { SlashEntryView } from "../slash-menu/types.ts";
import { useSlotOpenUrl, useSlotSession } from "../slot-session.ts";
import { useModelPicker } from "../use-model-picker.ts";
import { useSlashMenu } from "../use-slash-menu.tsx";
import { AccountChip, type ComposerAccount } from "./account-chip.tsx";
import styles from "./agent-composer.module.css";
import { AttachMenu } from "./attach-menu.tsx";
import { AttachmentChips } from "./attachment-chips.tsx";
import { ComposerSlot } from "./composer-slot.tsx";
import { textareaMenuKey, useComposerTextarea } from "./composer-textarea.ts";
import {
  type HistoryBrowse,
  type HistoryStep,
  nextEntry,
  previousEntry,
} from "./history.ts";
import { HistorySearch } from "./history-search.tsx";
import { fileMentionOfPath } from "./mention-draft.ts";
import type { MentionTrigger } from "./mention-field.ts";
import {
  MentionInput,
  type MentionInputHandle,
  type MentionKey,
} from "./mention-input.tsx";
import { useMentionMenu } from "./mention-menu.tsx";
import { ModeMenu, ToggleChips } from "./session-controls.tsx";
import { runComposerCommand } from "./slash-actions.ts";
import { StagedWindowBanner, WindowSharePicker } from "./window-share.tsx";

const IMAGE_PATH = /\.(png|jpe?g|gif|webp)$/i;
const COMPOSER_ATTRS = {
  "data-composer-input": "",
  "data-tab-focus": "",
} as const;

/**
 * composer의 일을 agent command가 부르는 통로. composer가 입력 칸과 picker를 쥐고 있어 화면이 이것을 통해 부른다.
 * 그릴 때마다 최신 것으로 바뀐다.
 */
export interface ComposerKeys {
  /** 입력 칸에 focus가 있다. */
  readonly focused: () => boolean;
  /** 입력 칸 안에 고른 글이 있다. */
  readonly selected: () => boolean;
  /** `/` 또는 `@` 메뉴가 열려 있다. */
  readonly menuOpen: boolean;
  /** model picker가 있다(model을 고를 수 있는 session). */
  readonly canPicker: boolean;
  readonly send: (delivery: Delivery) => void;
  readonly newline: () => void;
  readonly clear: () => void;
  readonly togglePicker: () => void;
  /** ↑·↓로 입력 history를 넘길 수 있다. 캐럿이 첫 줄(끝 줄)이고 글이 비었거나 넘기는 중일 때다. */
  readonly canHistoryPrevious: () => boolean;
  readonly canHistoryNext: () => boolean;
  readonly historyPrevious: () => void;
  readonly historyNext: () => void;
  /** Ctrl+R 검색 상자를 연다. */
  readonly openHistorySearch: () => void;
}

interface AgentComposerProps {
  /** `/` 명령 창과 `@` 후보 찾기가 읽는 통로. */
  source: Pick<AgentTabSource, "acp" | "draft" | "mentions">;
  /** model 단추·picker와 `/` 명령 창이 그리는 session 기능. 아직 모르면 null이다. */
  meta: AcpSessionMeta | null;
  /** 어떤 칸을 그릴지. */
  capabilities: AcpCapabilities;
  /**
   * 사람이 보낸 글, 새 것이 앞이다. 부를 때마다 최신 대화에서 읽는다. ↑↓ 판정과 검색 상자를 열 때만 부른다(그릴 때마다
   * 모으면 긴 대화의 글 조각마다 대화 전체를 훑는다).
   */
  history: () => readonly string[];
  /** model과 축 값을 정한다. 접수되었는지 돌려준다. */
  onChooseModel: (
    model: string,
    options: Record<string, string>,
  ) => Promise<boolean>;
  /** null이면 아직 만들지 않은 새 session이다. */
  session: string | null;
  agentName: string;
  /** 입력 중인 글과 커서와 칩과 그림 첨부. 세션 메모리에 남는 값이다. */
  draft: Pick<Draft, "text" | "selection" | "mentions" | "attachments">;
  /** OS 파일의 절대 경로. 경로가 없는 파일이면 null이다. 없으면 이미지만 붙는다. */
  pathOf?: (file: File) => string | null;
  /** Explorer에서 끌어 온 이미지 파일을 읽는다. 없거나 읽지 못하면 file 칩으로 붙는다. */
  readImage?: (path: string) => Promise<File | null>;
  /** 일하는 중이다(turn이 돌거나 질문·승인을 기다림). [Stop]이 보이고 보내기는 `runningSend`를 따른다. */
  working: boolean;
  /** turn이 도는 중 기본 Enter 동작(`shell.chat.running_send`). */
  runningSend?: ChatRunningSend;
  /** 도는 중 Cmd/Ctrl을 누르고 있어 반대쪽 전달(Queue ↔ Steer)을 미리 보는 중. */
  modPreview?: boolean;
  /** 기본 보내기(`agent.send`) 단축키 이름. */
  sendShortcut?: string | null;
  /** 반대쪽 전달(`agent.send-now`) 단축키 이름. */
  alternateShortcut?: string | null;
  /** 보내는 중이거나 결과를 모르는 말이 있으면 글을 고치지 못한다. */
  locked: boolean;
  /** 글과 내용 첨부가 본문 상한을 넘는다. 보내지 못한다. */
  tooLong: boolean;
  /** 연결이 끊겨 지금은 보낼 수 없다. 글은 그대로 쓸 수 있다. */
  offline: boolean;
  /** archive한 session이다. 입력칸 없이 안내 한 줄만 둔다. */
  readOnly: boolean;
  /** 글이 비어 있을 때 입력칸에 보이는 안내. */
  hint?: string;
  /** 이 대화의 자리. home은 null이라 자리 칸을 그리지 않고 `@`의 file 후보도 없다. */
  workspace: { readonly kind: "project" | "app"; readonly name: string } | null;
  /** 자리 chip에 붙는 기계. 없으면 기계를 보이지 않는다. */
  machine?: ComposerMachine;
  /** 이 session의 mode. 주면 입력칸 아래 줄에 mode 단추로 그린다. 아직 없는 session과 archive한 session에는 주지 않는다. */
  mode?: {
    readonly current: string | null;
    readonly choices: readonly AcpChoice[];
    readonly onChange: (mode: string) => void;
  };
  /** 켜고 끄는 session 설정(Plan mode, Fast). 주면 입력칸 아래 줄에 chip으로 그린다. */
  toggles?: {
    readonly items: readonly AcpToggle[];
    readonly onToggle: (id: string, on: boolean) => void;
  };
  /** 이 session의 provider 계정. 주면 model 단추 옆에 계정 chip을 그린다(계정이 둘 이상인 provider의 model일 때만 보인다). */
  account?: ComposerAccount;
  /** model picker의 Roles 절에서 role을 골랐다. 이 session만 그 role의 model로 바꾼다. */
  onUseRole: (role: string) => Promise<boolean>;
  onDraft: (
    patch: Partial<
      Pick<Draft, "text" | "selection" | "mentions" | "attachments">
    >,
  ) => void;
  /** 글이나 chip을 보낸다. 일하는 중이면 다음 turn을 기다리는 줄이 된다(`next_turn`). `steer`는 도는 turn에 든다. */
  onSend: (delivery: Delivery) => void;
  /** shell mode(`!`)에서 보냈다. 앞 `!`와 앞뒤 빈칸을 뗀 명령이다. */
  onShell: (command: string) => void;
  onStop: () => void;
  /** `/` 창에서 명령을 골랐거나 `/이름 인자`를 보냈다. permissions처럼 보기를 여는 명령은 host가 연다. */
  onCommand: (entry: SlashEntryView, argument: string) => void;
  localCommands?: Parameters<typeof useSlashMenu>[0]["localCommands"];
  /** model을 바꾸지 못했다. */
  onProblem: () => void;
  /** 아래 줄 오른쪽 끝에 놓는 사용량(창·token·금액). 없으면 비운다. */
  usage?: ReactNode;
  /** 올라갈 때마다 입력칸에 focus를 옮기고 커서를 글 끝에 둔다(대화의 `!` 코드 블록 단추). */
  focusSignal?: number;
  /** 로컬 Windows 네이티브 창 단일 turn 공유. 로컬 desktop Lophn 대화에만 준다. */
  windowShare?: {
    readonly source: NativeWindowSource;
    readonly staged: NativeWindowSummary | null;
    readonly onStage: (window: NativeWindowSummary) => void;
    readonly onClear: () => void;
  };
  /** agent command가 composer를 부르는 통로. 입력칸이 있는 동안만 값이 있다. */
  keys: { current: ComposerKeys | null };
}

/** 자리 chip의 기계. `choices`가 있으면 chip이 기계를 고르는 menu를 연다(아직 만들지 않은 새 session만). */
export interface ComposerMachine {
  /** chip에 붙는 기계 꼬리표. */
  readonly tag: ReactNode;
  readonly choices?: readonly {
    readonly key: string;
    readonly label: string;
    readonly current: boolean;
    /** 있으면 고를 수 없고 이 글이 이유로 줄 끝에 보인다. */
    readonly unavailable?: string;
  }[];
  readonly onPick?: (key: string) => void;
}

export function AgentComposer(props: AgentComposerProps): ReactNode {
  if (props.readOnly) {
    return (
      <div className={styles.composer} data-agent-composer="">
        <p className={styles.readOnly} data-read-only="">
          <Icon icon={commonIcons.archive} pixels={iconPixels("base")} />
          {t("conversation.notice.session-archived")}
        </p>
      </div>
    );
  }
  return <OpenComposer {...props} />;
}

function OpenComposer(props: AgentComposerProps): ReactNode {
  const { draft, working, locked, tooLong, offline } = props;
  const input = useRef<MentionInputHandle>(null);
  const boxWrap = useRef<HTMLDivElement>(null);
  // 끌어 놓는 중이다. 입력칸 테두리로 보인다.
  const [dropping, setDropping] = useState(false);
  const [dropProblem, setDropProblem] = useState<string | null>(null);
  const [resolvingDrop, setResolvingDrop] = useState(false);
  const pendingDrops = useRef(new Set<AbortController>());
  // 붙이지 못한 파일(경로 없음, 너무 큰 이미지)이 있었다. 다음 첨부까지 남는다.
  const [skipped, setSkipped] = useState(false);
  const [trigger, setTrigger] = useState<MentionTrigger | null>(null);
  const [preview, setPreview] = useState<MentionContent | null>(null);
  const [menuPos, setMenuPos] = useState<{
    left: number;
    bottom: number;
  } | null>(null);
  const { capabilities } = props;
  const picker = useModelPicker({
    meta: props.meta,
    effort: capabilities.effort,
    session: props.session,
    onChoose: props.onChooseModel,
    onProblem: props.onProblem,
    canUseRole: capabilities.roles,
    onUseRole: props.onUseRole,
  });
  const [modeOpen, setModeOpen] = useState(false);
  const [changingAccount, setChangingAccount] = useState(false);
  // ↑↓로 넘기는 중인 자리. 글을 치거나 보내면 끝난다. 그릴 때마다 정할 값이 아니라 ref에 둔다.
  const browse = useRef<HistoryBrowse | null>(null);
  const onPromptChange = (
    next: Pick<Draft, "text" | "mentions" | "selection">,
  ) => {
    if (next.text !== draft.text) browse.current = null;
    props.onDraft(next);
  };
  const textarea = useComposerTextarea({
    draft: {
      text: draft.text,
      mentions: draft.mentions,
      selection: draft.selection,
    },
    readOnly: locked,
    onChange: onPromptChange,
    onTrigger: setTrigger,
  });
  const currentInput = () => input.current ?? textarea.editor();
  // 검색 상자가 열린 동안은 연 때의 history를 든다(null이면 닫혀 있다).
  const [search, setSearch] = useState<readonly string[] | null>(null);
  // `!`로 시작하는 글은 shell을 돌리는 명령이다. capability가 없는 곳에서는 보통 글이다.
  const shellMode = capabilities.shell && draft.text.startsWith("!");
  const shellCommand = shellMode ? draft.text.slice(1).trim() : "";
  const dropScope = useRef({
    session: props.session,
    source: props.source,
    disabled: locked || shellMode,
  });
  dropScope.current = {
    session: props.session,
    source: props.source,
    disabled: locked || shellMode,
  };
  useEffect(() => {
    setDropProblem(null);
    setResolvingDrop(false);
    return () => {
      for (const controller of pendingDrops.current) controller.abort();
      pendingDrops.current.clear();
    };
  }, [props.session, props.source]);
  const clearText = () =>
    props.onDraft({ text: "", selection: [0, 0], mentions: [] });

  const mentionSources = useMentionSources();
  const sourceIcons = useMemo(() => {
    const map = new Map<string, PluginIcon>();
    for (const source of mentionSources) map.set(source.id, source.icon);
    return map;
  }, [mentionSources]);
  const mentionCtx = useMemo<MentionSourceContext>(
    () => ({
      session: props.session,
      meta: props.meta,
      source: props.source,
    }),
    [props.session, props.meta, props.source],
  );

  const slash = useSlashMenu({
    source: props.source,
    onSend: () => send(),
    session: props.session,
    commands: props.meta?.commands ?? [],
    localCommands: props.localCommands,
    text: draft.text,
    agentName: props.agentName,
    harness: props.meta?.harness ?? null,
    working,
    onRun: (entry, argument) => {
      // picker와 mode menu는 composer 안 상태라 화면에 올리기 전에 여기서 연다.
      const handled = runComposerCommand(entry, argument, {
        meta: props.meta,
        mode: props.mode ?? null,
        openPicker: () => picker.props.onOpenChange(true),
        openMode: () => setModeOpen(true),
        chooseModel: (model) =>
          picker.props.onPick({ provider: "", modelName: model }),
        chooseOptions: (model, options) =>
          void props.onChooseModel(model, options).then((done) => {
            if (!done) props.onProblem();
          }),
        onProblem: props.onProblem,
      });
      if (handled) clearText();
      else props.onCommand(entry, argument);
    },
    onText: (text) =>
      props.onDraft({
        text,
        selection: [text.length, text.length],
        mentions: [],
      }),
  });

  const mention = useMentionMenu({
    trigger,
    enabled: !shellMode && !locked && slash.menu === null && search === null,
    isHome: props.workspace === null,
    sources: mentionSources,
    ctx: mentionCtx,
    onInsert: (from, to, inserted) => {
      browse.current = null;
      currentInput()?.replaceWithMention(from, to, inserted);
      setTrigger(null);
    },
  });

  // `@` menu를 caret 옆(`view.coordsAtPos`)에 놓는다.
  useLayoutEffect(() => {
    if (!mention.open || trigger === null) {
      setMenuPos(null);
      return;
    }
    const wrap = boxWrap.current;
    const rect = currentInput()?.caretRect(trigger.from) ?? null;
    if (wrap === null || rect === null) {
      setMenuPos(null);
      return;
    }
    const wrapRect = wrap.getBoundingClientRect();
    const menuWidth = Math.min(360, wrapRect.width);
    const rawLeft = rect.left - wrapRect.left;
    const left = Math.max(
      0,
      Math.min(rawLeft, Math.max(0, wrapRect.width - menuWidth)),
    );
    const bottom = Math.max(0, wrapRect.bottom - rect.top + 6);
    setMenuPos({ left, bottom });
  }, [mention.open, trigger?.from, draft.text]);

  // model이 없으면 보내도 turn이 시작하지 못한다. 보내기 전에 막고 이유를 입력칸 안에 보인다.
  const hasDraft = draft.text.trim().length > 0 || draft.attachments.length > 0;
  const canSend =
    !locked &&
    !offline &&
    !changingAccount &&
    (shellMode ? shellCommand !== "" : !tooLong && !picker.noModel && hasDraft);

  const runningSend: ChatRunningSend = props.runningSend ?? "queue";
  const previewAlternate =
    working &&
    !shellMode &&
    capabilities.steer &&
    hasDraft &&
    (props.modPreview ?? false);
  const defaultDelivery: Delivery =
    working && !shellMode
      ? runningSendDelivery(runningSend, capabilities.steer, false)
      : "next_turn";
  const primaryDelivery: Delivery =
    working && !shellMode
      ? runningSendDelivery(runningSend, capabilities.steer, previewAlternate)
      : "next_turn";

  // [Stop] 두 번 연타 방지. turn이 멈추면 바로 푼다.
  const [stopCooling, setStopCooling] = useState(false);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!working) {
      if (stopTimer.current !== null) clearTimeout(stopTimer.current);
      stopTimer.current = null;
      setStopCooling(false);
    }
    return () => {
      if (stopTimer.current !== null) clearTimeout(stopTimer.current);
    };
  }, [working]);
  const handleStop = () => {
    if (!working || offline || stopCooling) return;
    setStopCooling(true);
    props.onStop();
    stopTimer.current = setTimeout(() => {
      stopTimer.current = null;
      setStopCooling(false);
    }, 600);
  };

  // 아래 줄의 pill과 상태 줄은 slot `conversation.composer_pill`·`conversation.status_item`의 항목이다.
  // 내장 항목은 그 안의 등록이고 plugin의 값과 component가 priority 순으로 옆에 선다.
  const slotSession = useSlotSession();
  const openUrl = useSlotOpenUrl();
  const pills = usePlaceItems("composer_pill", {
    session: slotSession,
    builtins: {
      [FRAME_BUILTIN.model]:
        capabilities.model && props.meta !== null ? (
          props.meta.harness === null ? (
            <ModelPicker {...picker.props} />
          ) : (
            // 서드파티 harness GUI의 model은 각 CLI가 정하므로 lophn model 관리 줄을 숨긴다.
            <ManageModelsContext.Provider value={null}>
              <ModelPicker {...picker.props} />
            </ManageModelsContext.Provider>
          )
        ) : null,
      [FRAME_BUILTIN.toggles]:
        props.toggles === undefined ? null : (
          <ToggleChips
            toggles={props.toggles.items}
            onToggle={props.toggles.onToggle}
          />
        ),
      [FRAME_BUILTIN.mode]:
        props.mode === undefined ? null : (
          <ModeMenu
            current={props.mode.current}
            choices={props.mode.choices}
            onChange={props.mode.onChange}
            open={modeOpen}
            onOpenChange={setModeOpen}
          />
        ),
    },
    onOpenUrl: openUrl,
  });
  const accountProvider =
    props.meta?.harness === null
      ? props.meta.model?.model.split("/", 1)[0]
      : undefined;
  const account =
    props.account === undefined || !accountProvider ? null : (
      <AccountChip
        {...props.account}
        provider={accountProvider}
        session={props.session}
        working={working}
        disabled={locked || working || offline}
        changing={changingAccount}
        onChanging={setChangingAccount}
        onProblem={props.onProblem}
      />
    );
  const statusItems = usePlaceItems("status_item", {
    session: slotSession,
    builtins: { [FRAME_BUILTIN.usage]: props.usage },
    onOpenUrl: openUrl,
  });

  const insertFileMention = (path: string) => {
    if (shellMode || locked) return;
    browse.current = null;
    currentInput()?.insertMention(fileMentionOfPath(path));
  };

  const attachImages = (added: readonly Attachment[], missed: number) => {
    if (shellMode) return;
    // 이미지를 못 받는 source에는 이미지를 붙이지 않는다.
    const kept = capabilities.images ? added : [];
    setSkipped(missed + added.length - kept.length > 0);
    if (kept.length === 0) return;
    props.onDraft({
      attachments: withAttachments(draft.attachments, kept),
    });
  };

  const attachFiles = (files: readonly File[]) => {
    if (shellMode || locked) return;
    const {
      attachments,
      files: filePaths,
      skipped: missed,
    } = attachmentsOf(files, props.pathOf ?? (() => null), (image) =>
      URL.createObjectURL(image),
    );
    attachImages(attachments, missed);
    for (const item of filePaths) {
      insertFileMention(item.path);
    }
  };

  const remove = (item: Attachment) => {
    URL.revokeObjectURL(item.url);
    props.onDraft({
      attachments: draft.attachments.filter((other) => other !== item),
    });
  };

  const dragOver = (event: DragEvent<HTMLElement>) => {
    const types = event.dataTransfer.types;
    if (
      locked ||
      shellMode ||
      (!types.includes(PATH_DRAG_TYPE) &&
        !types.includes("Files") &&
        !types.includes(ATTACHMENT_DRAG_TYPE))
    ) {
      return;
    }
    // 멈추지 않고 올려 보낸다. 칸은 defaultPrevented를 보고 탭으로 열지 않고 강조를 끈다.
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDropping(true);
  };
  const drop = (event: DragEvent<HTMLElement>) => {
    setDropping(false);
    if (locked || shellMode) return;
    if (event.dataTransfer.types.includes(ATTACHMENT_DRAG_TYPE)) {
      event.preventDefault();
      const item = readAttachmentDrag(
        event.dataTransfer.getData(ATTACHMENT_DRAG_TYPE),
      );
      if (item === null) {
        setDropProblem(t("conversation.error.mention-resolve-failed"));
      } else {
        attachSourceItem(item, event.clientX, event.clientY);
      }
      return;
    }
    const path = event.dataTransfer.getData(PATH_DRAG_TYPE);
    const files = [...event.dataTransfer.files];
    if (path === "" && files.length === 0) return;
    event.preventDefault();
    if (path === "") attachFiles(files);
    else void attachPath(path);
  };
  const attachSourceItem = (item: AttachmentDragItem, x: number, y: number) => {
    setDropProblem(null);
    const source = mentionSources.find(
      (candidate) => candidate.id === item.source,
    );
    if (source === undefined || !source.available(mentionCtx)) {
      setDropProblem(t("conversation.error.mention-resolve-failed"));
      return;
    }
    const reserved = currentInput()?.reserveMentionDrop(x, y);
    if (reserved === null || reserved === undefined) return;
    browse.current = null;
    mention.close();
    const scope = dropScope.current;
    const controller = new AbortController();
    pendingDrops.current.add(controller);
    setResolvingDrop(true);
    controller.signal.addEventListener("abort", () => reserved.cancel(), {
      once: true,
    });
    void resolveMentionChoice(
      source,
      mentionCtx,
      { id: item.id, name: item.title },
      controller.signal,
    ).then((resolved) => {
      if (pendingDrops.current.delete(controller)) {
        setResolvingDrop(pendingDrops.current.size > 0);
      }
      const current = dropScope.current;
      if (
        controller.signal.aborted ||
        !reserved.active() ||
        current.session !== scope.session ||
        current.source !== scope.source ||
        current.disabled
      ) {
        reserved.cancel();
        return;
      }
      if (!resolved.ok) {
        reserved.cancel();
        setDropProblem(resolveMentionError(resolved.code, source.title));
        return;
      }
      reserved.insert(resolved.value);
    });
  };
  // 이미지 파일은 붙여 넣은 이미지처럼 그림으로 붙고, 그 밖은 글 속 file 칩이다.
  const attachPath = async (path: string) => {
    const image =
      IMAGE_PATH.test(path) && props.readImage !== undefined
        ? await props.readImage(path)
        : null;
    if (image === null) insertFileMention(path);
    else attachFiles([image]);
  };

  const send = (delivery: Delivery = defaultDelivery) => {
    if (!canSend || textarea.isComposing()) return;
    browse.current = null;
    if (shellMode) props.onShell(shellCommand);
    else if (
      draft.text.startsWith("/") &&
      !draft.text.includes("\n") &&
      capabilities.commands
    ) {
      void slash.submit();
    } else props.onSend(delivery);
  };

  const menuOpen = slash.menu !== null || mention.open;

  // ↑↓ history는 입력칸에 focus가 있고 `/`·`@` 메뉴와 검색 상자가 닫혀 있을 때만 된다.
  const historyReady = () =>
    currentInput()?.focused() === true &&
    !menuOpen &&
    search === null &&
    !locked;
  const moveHistory = (step: HistoryStep | null) => {
    if (step === null) return;
    browse.current = step.browse;
    // 입력 history는 글만 되돌리고 칩은 되살리지 않는다.
    props.onDraft({
      text: step.text,
      selection: [step.text.length, step.text.length],
      mentions: [],
    });
  };
  const pickHistory = (text: string) => {
    setSearch(null);
    browse.current = null;
    props.onDraft({
      text,
      selection: [text.length, text.length],
      mentions: [],
    });
    currentInput()?.focus(true);
  };
  const closeHistory = () => {
    setSearch(null);
    currentInput()?.focus();
  };

  const handleKey = useCallback(
    (key: MentionKey): boolean => {
      if (
        shellMode &&
        draft.text === "!" &&
        (key === "Escape" || key === "Backspace")
      ) {
        clearText();
        return true;
      }
      if (mention.onKey(key)) return true;
      if (slash.onKey(key)) return true;
      return false;
    },
    [shellMode, draft.text, mention.onKey, slash.onKey],
  );

  // 화면의 agent command가 이 composer를 부른다. 그릴 때마다 최신 값으로 다시 건다.
  useLayoutEffect(() => {
    const handle: ComposerKeys = {
      focused: () => currentInput()?.focused() === true,
      selected: () => currentInput()?.selected() === true,
      menuOpen,
      canPicker: capabilities.model && props.meta !== null,
      send,
      newline: () => currentInput()?.newline(),
      clear: clearText,
      togglePicker: () => picker.props.onOpenChange(!picker.props.open),
      // 싼 판정을 먼저 한다. 글이 비었는지 보려고 history를 읽는 것은 그 뒤다.
      canHistoryPrevious: () =>
        historyReady() &&
        currentInput()?.onFirstLine() === true &&
        (browse.current !== null || draft.text === "") &&
        previousEntry(props.history(), draft.text, browse.current) !== null,
      // 넘기는 중일 때만 된다(`nextEntry`가 null이 되는 것도 그때뿐이다).
      canHistoryNext: () =>
        historyReady() &&
        browse.current !== null &&
        currentInput()?.onLastLine() === true,
      historyPrevious: () =>
        moveHistory(previousEntry(props.history(), draft.text, browse.current)),
      historyNext: () =>
        moveHistory(nextEntry(props.history(), browse.current)),
      openHistorySearch: () => setSearch(props.history()),
    };
    props.keys.current = handle;
    return () => {
      if (props.keys.current === handle) props.keys.current = null;
    };
  });

  // 대화의 `!` 코드 블록 단추가 글을 채우고 나면 입력칸에 focus를 옮기고 커서를 끝에 둔다.
  useLayoutEffect(() => {
    if (!props.focusSignal) return;
    currentInput()?.focus(true);
  }, [props.focusSignal]);

  const inputPlaceholder =
    working && !shellMode
      ? capabilities.steer
        ? runningSend === "steer"
          ? props.alternateShortcut
            ? t("conversation.notice.working-steer-queue", {
                agent: props.agentName,
                shortcut: props.alternateShortcut,
              })
            : t("conversation.notice.working-steer", {
                agent: props.agentName,
              })
          : props.alternateShortcut
            ? t("conversation.notice.working-queue-steer", {
                agent: props.agentName,
                shortcut: props.alternateShortcut,
              })
            : t("conversation.notice.working-next-turn", {
                agent: props.agentName,
              })
        : t("conversation.notice.working-next-turn", {
            agent: props.agentName,
          })
      : props.hint;

  const textareaProps = {
    ...COMPOSER_ATTRS,
    value: draft.text,
    placeholder: inputPlaceholder ?? "",
    readOnly: locked,
    "aria-label": t("conversation.label.composer-message"),
    ref: textarea.bind,
    onChange: (event: ChangeEvent<HTMLTextAreaElement>) =>
      textarea.change(event.currentTarget),
    onSelect: (event: SyntheticEvent<HTMLTextAreaElement>) =>
      textarea.change(event.currentTarget),
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (locked || textarea.isComposing()) return;
      const key = textareaMenuKey(event.nativeEvent);
      if (key !== null && handleKey(key)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => {
      const files = [...event.clipboardData.files];
      if (files.length === 0 || locked || shellMode) return;
      event.preventDefault();
      attachFiles(files);
    },
    onCompositionStart: (event: CompositionEvent<HTMLTextAreaElement>) =>
      textarea.composition(true, event.currentTarget),
    onCompositionEnd: (event: CompositionEvent<HTMLTextAreaElement>) =>
      textarea.composition(false, event.currentTarget),
  };
  const canStop = working && !offline && !stopCooling;
  const submit = () => send(primaryDelivery);
  const sendIcon =
    !working || shellMode
      ? conversationIcons.send
      : primaryDelivery === "steer"
        ? actionIcons.send
        : conversationIcons.request;
  const sendLabel = t(
    !working || shellMode
      ? "conversation.button.send"
      : primaryDelivery === "steer"
        ? "conversation.button.steer"
        : "conversation.button.queue",
  );
  const shortcut = previewAlternate
    ? props.alternateShortcut
    : props.sendShortcut;
  const sendTooltip = shortcut
    ? t("conversation.label.send-shortcut", { label: sendLabel, shortcut })
    : sendLabel;
  const parts = {
    attachments: (
      <>
        {props.windowShare?.staged != null ? (
          <StagedWindowBanner
            window={props.windowShare.staged}
            disabled={locked}
            onClear={props.windowShare.onClear}
          />
        ) : null}
        <AttachmentChips
          attachments={draft.attachments}
          {...(locked ? {} : { onRemove: remove })}
        />
      </>
    ),
    input: (
      <div
        className={styles.inputRow}
        data-key-context={shellMode && draft.text === "!" ? "modal" : undefined}
      >
        {shellMode ? (
          <Tooltip content={t("conversation.label.shell-chip-tooltip")}>
            <span className={styles.shellChip} data-shell-chip="">
              <Icon
                icon={conversationIcons.shell}
                pixels={iconPixels("small")}
              />
              {t("conversation.label.shell-chip")}
            </span>
          </Tooltip>
        ) : null}
        <ComposerSlot
          name="conversation.composer_input"
          props={{ session: slotSession, textareaProps }}
          builtin={
            <MentionInput
              ref={input}
              className={styles.input}
              text={draft.text}
              mentions={draft.mentions}
              selection={draft.selection}
              placeholder={inputPlaceholder}
              readOnly={locked}
              ariaLabel={t("conversation.label.composer-message")}
              contentAttributes={COMPOSER_ATTRS}
              sourceIcons={sourceIcons}
              onKey={handleKey}
              onTrigger={setTrigger}
              onChange={(text, mentions, selection) =>
                onPromptChange({ text, mentions, selection })
              }
              onPasteFiles={attachFiles}
              onPreviewContent={setPreview}
            />
          }
        />
      </div>
    ),
    feedback: (
      <>
        {shellMode ? (
          <p className={styles.shellHint} data-shell-hint="">
            {t("conversation.notice.shell-mode")}
          </p>
        ) : null}
        {skipped ? (
          <p className={styles.problem} data-attach-skipped="" role="status">
            {t("conversation.error.attach-skipped")}
          </p>
        ) : null}
        {resolvingDrop ? (
          <p className={styles.working} role="status">
            {t("conversation.notice.mention-resolving")}
          </p>
        ) : null}
        {dropProblem !== null ? (
          <p className={styles.problem} role="status">
            {dropProblem}
          </p>
        ) : null}
        {tooLong ? (
          <p className={styles.problem} data-too-long="" role="status">
            {t("conversation.error.too-long")}
          </p>
        ) : null}
        {picker.noModel && !shellMode ? (
          <p className={styles.problem} data-no-model="" role="status">
            {t("conversation.error.no-model")}
          </p>
        ) : null}
      </>
    ),
    attach: (
      <>
        <AttachMenu
          disabled={locked || shellMode}
          canImages={capabilities.images}
          sources={mentionSources}
          ctx={mentionCtx}
          onPickFiles={attachFiles}
          onPickMention={(picked) => {
            browse.current = null;
            currentInput()?.insertMention(picked);
          }}
        />
        {props.windowShare === undefined ? null : (
          <WindowSharePicker
            source={props.windowShare.source}
            disabled={locked || shellMode || offline}
            staged={props.windowShare.staged}
            onConfirm={props.windowShare.onStage}
          />
        )}
      </>
    ),
    options: pills,
    stop: working ? (
      <Tooltip content={t("conversation.button.stop")}>
        <IconButton
          icon={conversationIcons.stop}
          label={t("conversation.button.stop")}
          variant="secondary"
          size="sm"
          data-composer-action="stop"
          data-secondary={canSend ? "" : undefined}
          disabled={offline || stopCooling}
          onClick={handleStop}
        />
      </Tooltip>
    ) : null,
    send: (
      <Tooltip content={sendTooltip}>
        <IconButton
          icon={sendIcon}
          label={sendLabel}
          variant="secondary"
          size="sm"
          data-composer-action="send"
          data-delivery={working && !shellMode ? primaryDelivery : undefined}
          data-steer-preview={previewAlternate ? "" : undefined}
          disabled={!canSend}
          onClick={submit}
        />
      </Tooltip>
    ),
  };

  return (
    <div
      className={styles.composer}
      data-agent-composer=""
      data-key-context="composer"
    >
      {offline ? (
        <p className={styles.note}>{t("conversation.notice.offline")}</p>
      ) : null}
      <div
        ref={boxWrap}
        className={styles.boxWrap}
        data-key-context={menuOpen ? "slashMenu" : undefined}
      >
        {search !== null ? (
          <div className={styles.slash}>
            <HistorySearch
              history={search}
              onPick={pickHistory}
              onClose={closeHistory}
            />
          </div>
        ) : slash.menu !== null ? (
          <div className={styles.slash}>{slash.menu}</div>
        ) : mention.menu !== null ? (
          <div
            className={styles.mentionAnchor}
            style={
              menuPos === null
                ? undefined
                : { left: menuPos.left, bottom: menuPos.bottom }
            }
          >
            {mention.menu}
          </div>
        ) : null}
        <div
          className={styles.box}
          data-composer-box=""
          data-locked={locked || undefined}
          data-shell={shellMode || undefined}
          data-drop={dropping || undefined}
          onDragOver={dragOver}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setDropping(false);
            }
          }}
          onDrop={drop}
        >
          <ComposerSlot
            name="conversation.composer"
            props={{
              session: slotSession,
              canSend,
              canStop,
              working,
              locked,
              offline,
              delivery: primaryDelivery,
              sendLabel,
              send: submit,
              stop: handleStop,
              parts,
            }}
            builtin={
              <>
                {parts.attachments}
                {parts.input}
                {parts.feedback}
                <div className={styles.row} data-composer-row="">
                  {parts.attach}
                  <span className={styles.spacer} />
                  <div className={styles.actions} data-composer-actions="">
                    {parts.options}
                    {parts.send}
                    {parts.stop}
                  </div>
                </div>
              </>
            }
          />
        </div>
      </div>
      {props.workspace === null &&
      account === null &&
      statusItems.length === 0 ? null : (
        <div className={styles.scope} data-composer-scope="">
          {props.workspace === null ? null : (
            <WorkspaceChip
              workspace={props.workspace}
              machine={props.machine}
              locked={locked || working}
            />
          )}
          {account}
          {statusItems.length === 0 ? null : (
            <span className={styles.usage}>{statusItems}</span>
          )}
        </div>
      )}
      {draft.mentions.some((one) => one.content !== undefined) ||
      preview !== null ? (
        <ContentPreview content={preview} onClose={() => setPreview(null)} />
      ) : null}
    </div>
  );
}

function WorkspaceChip({
  workspace,
  machine,
  locked,
}: {
  workspace: { readonly kind: "project" | "app"; readonly name: string };
  machine: ComposerMachine | undefined;
  locked: boolean;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const icon =
    workspace.kind === "app" ? workspaceIcons.appPanel : workspaceIcons.folder;
  const choices = machine?.choices;
  if (machine === undefined || choices === undefined) {
    return (
      <span className={styles.workspace} data-workspace-kind={workspace.kind}>
        <Icon icon={icon} pixels={iconPixels("small")} />
        {workspace.name}
        {machine?.tag}
      </span>
    );
  }
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      placement="beside"
      trigger={
        <Button
          size="sm"
          variant="ghost"
          icon={icon}
          trailingIcon={conversationIcons.expand}
          disabled={locked}
          data-workspace-kind={workspace.kind}
          data-composer-machine=""
        >
          {workspace.name}
          {machine.tag}
        </Button>
      }
    >
      <div
        className={styles.menu}
        role="group"
        aria-label={t("conversation.label.run-on-machine")}
      >
        {choices.map((choice) => (
          <PopoverRow
            key={choice.key}
            disabled={choice.unavailable !== undefined}
            onSelect={() => {
              setOpen(false);
              if (!choice.current) machine.onPick?.(choice.key);
            }}
          >
            <span className={styles.check}>
              {choice.current ? (
                <Icon
                  icon={conversationIcons.current}
                  pixels={iconPixels("base")}
                />
              ) : null}
            </span>
            {choice.label}
            {choice.unavailable === undefined ? null : (
              <span className={styles.reason}>{choice.unavailable}</span>
            )}
          </PopoverRow>
        ))}
      </div>
    </Popover>
  );
}
