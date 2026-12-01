// 작업 표시줄 양쪽에 앱과 기계 plugin의 tray 기여를 그린다. 앱 항목은 아이콘과 앱이 낸 짧은 글(tone 색)이다. 누르면 그 앱의 `tray` 화면이 항목 위(title bar면 아래)에 popup으로 뜬다. 바깥을 누르거나 창이 focus를 잃거나 Esc를 누르면 닫힌다.
// popup 머리의 pin을 켜면 바깥 누르기·창 blur·다른 항목 누르기로 닫히지 않는다(Esc와 자기 항목 다시 누르기는 닫는다). pin은 메모리에만 있다.
// 열린 popup은 창의 TrayMemory에 있고 Desktop이 workspace 밖에 놓은 TrayPopupLayer가 그린다. workspace를 옮겨 Tray 단추 줄이 새로 서도
// pin한 popup은 다시 mount되지 않는다(앱 화면도 다시 load되지 않는다). pin하지 않은 popup은 단추 줄이 내려갈 때 닫힌다.
// popup은 자기 <webview> 그릇을 가진다: 닫으면 화면도 닫히고 다시 열면 새로 load된다.

import { t } from "@lophn/i18n";
import { Tooltip } from "@lophn/ui/overlay";
import { IconToggle } from "@lophn/ui/primitives";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import type { TrayTone, TrayValue } from "../../../../protocol/apps/tray.ts";
import type {
  SlotRegistration,
  TrayPosition,
} from "../../../../protocol/plugins/mod.ts";
import { AppTabIcon } from "../../app-frame/app-icon.tsx";
import { useNotRunningFailure } from "../../app-frame/app-not-running.tsx";
import {
  HeadControls,
  HeadSlotScope,
  useHeadSlot,
} from "../../app-frame/app-tab-head.tsx";
import {
  appScreenLabel,
  useAppViews,
  useAppWorkspace,
} from "../../app-frame/app-views.tsx";
import { EmbeddedView } from "../../app-frame/embedded-view.tsx";
import {
  createWebviewHost,
  WebviewHostProvider,
  WebviewLayer,
  webviewSupported,
} from "../../app-frame/webview-host.tsx";
import {
  byTrayOrder,
  type ContributionPick,
  trayPositionOf,
  type TrayPositionPick,
} from "../../desktop/settings/shell/source.ts";
import { shellIcons } from "../../icons/mod.ts";
import type {
  AppConverter,
  AppRender,
  Converter,
  PluginRender,
} from "../../plugins/converters.ts";
import { appRegistration } from "../../plugins/registry.ts";
import { itemKey, SlotItem, useSlot } from "../../plugins/slot.tsx";
import { TrayLauncherButton, type TrayLaunchers } from "./launcher-button.tsx";
import {
  type PopupContent,
  type PopupPlace,
  type PopupSize,
  placePopup,
} from "./popup-place.ts";
import styles from "./tray.module.css";
import {
  createTrayMemory,
  type TrayMemory,
  type TrayOpen,
  type TrayPopupItem,
  useTrayMemory,
  useTrayOpen,
} from "./tray-memory.tsx";
import { useTrayValues } from "./use-tray-values.ts";

export interface TrayItem extends TrayPopupItem, ContributionPick {
  readonly text?: string;
  readonly tone?: TrayTone;
}

export const trayConverter: AppConverter<"tray"> = (
  contribution,
  { app, release, name },
) => [
  {
    ...appRegistration("shell.tray", { app, release, name, contribution }),
    position: contribution.position ?? "right",
  },
];

export const machineTrayConverter: Converter<"tray"> = (contribution, ctx) => [
  {
    slot: "shell.tray",
    owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
    contribution: contribution.id,
    title: contribution.title,
    priority: 0,
    position: contribution.position,
    render: {
      plugin: ctx.plugin,
      name: ctx.name,
      sha256: ctx.sha256,
      contribution,
      value: ctx.exportOf(contribution.body.component),
    } satisfies PluginRender,
  },
];

/** tray 기여와 앱의 마지막 tray 값으로 항목을 만든다. */
export function trayItems(
  off: readonly ContributionPick[],
  order: readonly ContributionPick[],
  registrations: readonly SlotRegistration[],
  values: readonly TrayValue[],
): readonly TrayItem[] {
  const items = registrations.flatMap((registration): TrayItem[] => {
    if (registration.owner.kind !== "app") return [];
    const { app, release } = registration.owner;
    const { name, contribution } = registration.render as AppRender<"tray">;
    const { id, title, app_screen } = contribution;
    if (off.some((item) => item.app === app && item.contribution === id))
      return [];
    const value = values.find((item) => item.app === app);
    return [
      {
        key: `${app}:${id}`,
        app,
        release,
        contribution: id,
        title: appScreenLabel(name, title),
        label: title,
        params: app_screen.args ?? {},
        ...(app_screen.size === undefined ? {} : { size: app_screen.size }),
        ...(value === undefined ? {} : { text: value.text, tone: value.tone }),
      },
    ];
  });
  return byTrayOrder(items, order);
}

function PopupBody({
  item,
  workspace,
  onFailed,
}: {
  item: TrayPopupItem;
  workspace: TrayOpen["workspace"];
  onFailed: () => void;
}) {
  const deps = useAppViews();
  const notRunning = useNotRunningFailure(item.app, item.label);
  if (deps === null) return null;
  return (
    <EmbeddedView
      views={deps.views}
      app={item.app}
      mode="live"
      release={item.release}
      place="tray"
      params={item.params}
      workspace={workspace}
      label={item.label}
      tabHead
      renderFailure={notRunning.renderFailure}
      onFailed={onFailed}
      onState={notRunning.onOpened}
    />
  );
}

function Popup({
  open,
  place,
  onPin,
  onClose,
  onContent,
}: {
  open: TrayOpen;
  place: PopupPlace;
  onPin: (pinned: boolean) => void;
  onClose: () => void;
  /** 앱 page가 알린 내용 크기에 머리 줄을 더한 popup 전체의 내용 크기. 범위로 선언한 쪽이 이것을 따른다. */
  onContent: (content: PopupContent) => void;
}) {
  const { item, side, pinned, anchor } = open;
  const deps = useAppViews();
  const box = useRef<HTMLDivElement>(null);
  // popup마다 자기 그릇을 가진다. 닫으면 그릇과 안의 화면이 함께 사라진다.
  const host = useMemo(() => createWebviewHost(), []);
  // 앱 화면이 useTabHead로 올린 머리 줄은 제목과 pin 사이에 그린다(card 칸이 없는 자리라 여기가 받는다).
  const [head, setHead] = useHeadSlot();
  const headRow = useRef<HTMLDivElement>(null);
  // 매번 새로 load하므로, load와(범위 크기면) 첫 유효 크기가 오고 <webview> 첫 frame이 그려질 때까지 숨겨 둔다.
  const needsSize = followsContent(item.size) && webviewSupported();
  const [loaded, setLoaded] = useState(false);
  const [sized, setSized] = useState(false);
  const [painted, setPainted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const ready = loaded && (!needsSize || sized);
  const waiting = deps !== null && !failed && !timedOut && !painted;
  const onFailed = useCallback(() => setFailed(true), []);
  useEffect(() => host.onLoaded(() => setLoaded(true)), [host]);
  useEffect(() => {
    if (!ready) return;
    // did-finish-load와 크기 갱신 뒤 <webview> 자리 반영과 guest 첫 frame paint를 기다린다.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPainted(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [ready]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setTimedOut(true), CONTENT_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  useEffect(
    () =>
      host.onContentSize((size) => {
        setSized(true);
        onContent({
          // 앱 화면은 popup 너비를 다 쓰므로 내용 너비가 곧 popup 너비다. 머리 줄은 좁으면 제목을 줄인다.
          width: size.width,
          height: size.height + (headRow.current?.offsetHeight ?? 0),
        });
      }),
    [host, onContent],
  );
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (pinned) return;
      const target = event.target as Node;
      if (!box.current?.contains(target) && !anchor?.contains(target))
        onClose();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    // 다른 화면의 <webview> 안을 누르면 DOM pointer event가 오지 않고 focus만 옮겨 간다.
    const blur = () =>
      setTimeout(() => {
        if (pinned) return;
        if (!box.current?.contains(document.activeElement)) onClose();
      }, 0);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
    };
  }, [anchor, onClose, pinned]);
  return createPortal(
    <div
      ref={box}
      className={styles.popup}
      role="dialog"
      aria-label={item.title}
      data-tray-popup={item.key}
      data-side={side}
      data-waiting={waiting ? "" : undefined}
      style={place}
    >
      <div ref={headRow} className={styles.head}>
        <span className={styles.title}>{item.title}</span>
        {head?.center === undefined ? <span className={styles.grow} /> : null}
        <HeadControls spec={head} />
        <IconToggle
          icon={shellIcons.pin}
          label={t(
            pinned ? "shell.button.tray-unpin" : "shell.button.tray-pin",
          )}
          size="sm"
          pressed={pinned}
          data-tray-pin=""
          onClick={() => onPin(!pinned)}
        />
      </div>
      <WebviewHostProvider value={host}>
        <div className={styles.body}>
          <HeadSlotScope set={setHead} actionsOnly>
            <PopupBody
              item={item}
              workspace={open.workspace}
              onFailed={onFailed}
            />
          </HeadSlotScope>
        </div>
        <WebviewLayer host={host} />
      </WebviewHostProvider>
    </div>,
    document.body,
  );
}

/** 범위로 선언한 쪽이 있으면 popup 크기가 앱 page가 알린 내용 크기를 따른다. */
function followsContent(size: PopupSize | undefined): boolean {
  return (
    (size?.width !== undefined && typeof size.width !== "number") ||
    (size?.height !== undefined && typeof size.height !== "number")
  );
}

/** load와 내용 크기를 기다리는 가장 긴 시간. 앱이 응답하지 않아도 popup은 뜬다. */
const CONTENT_WAIT_MS = 600;

/** 창의 열린 tray popup. Desktop이 workspace 밖에 한 번 놓아 workspace를 옮겨도 다시 mount되지 않는다. */
export function TrayPopupLayer({ memory }: { memory: TrayMemory }) {
  const open = useTrayOpen(memory);
  const key = open?.item.key ?? null;
  // 항목마다 앱 page가 마지막으로 알린 내용 크기. 다시 열면 기본 크기로 떴다가 줄지 않고 처음부터 그 크기로 뜬다.
  const [contents, setContents] = useState<ReadonlyMap<string, PopupContent>>(
    () => new Map(),
  );
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const resize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const onContent = useCallback(
    (size: PopupContent) => {
      if (key === null) return;
      setContents((was) => {
        const known = was.get(key);
        if (known?.width === size.width && known.height === size.height)
          return was;
        return new Map(was).set(key, size);
      });
    },
    [key],
  );
  const close = useCallback(() => memory.set(null), [memory]);
  if (open === null) return null;
  const place = placePopup(
    open.anchorX,
    { width },
    open.item.size,
    contents.get(open.item.key),
  );
  return (
    <Popup
      key={open.item.key}
      open={open}
      place={place}
      onPin={(pinned) => {
        const now = memory.get();
        if (now !== null) memory.set({ ...now, pinned });
      }}
      onClose={close}
      onContent={onContent}
    />
  );
}

export function Tray({
  items,
  side,
  position = "right",
  iconOnly = false,
  open: initialOpen = null,
}: {
  items: readonly TrayItem[];
  /** popup이 항목 위(작업 표시줄)에 뜨는지 아래(title bar)에 뜨는지. */
  side: "above" | "below";
  position?: TrayPosition;
  /** title bar는 좁아서 글 없이 아이콘만 그린다. 글은 접근성 이름에 남는다. */
  iconOnly?: boolean;
  /** 처음부터 열려 있는 항목의 key(gallery). */
  open?: string | null;
}) {
  const shared = useTrayMemory();
  const [own] = useState(createTrayMemory);
  const memory = shared ?? own;
  const open = useTrayOpen(memory);
  const workspace = useAppWorkspace();
  const row = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const opened = (item: TrayItem, pinned: boolean): TrayOpen | null => {
    const button = buttons.current.get(item.key);
    if (button === undefined) return null;
    const bounds = button.getBoundingClientRect();
    return {
      item,
      side,
      position,
      anchorX:
        position === "left" ? { left: bounds.left } : { right: bounds.right },
      pinned,
      workspace,
      anchor: row.current,
    };
  };
  const openRef = useRef(opened);
  openRef.current = opened;
  // 처음부터 열린 항목(gallery).
  useEffect(() => {
    if (initialOpen === null || memory.get() !== null) return;
    const item = items.find((one) => one.key === initialOpen);
    if (item !== undefined) memory.set(openRef.current(item, false));
  }, []);
  // 단추 줄이 새로 서거나 항목·창 크기가 바뀌면 열린 popup의 자리와 항목을 이 줄에 맞춘다. workspace는 연 때 것을 둔다.
  // 항목이 목록에서 빠졌으면(앱을 지웠거나 tray에서 껐다) 닫는다.
  useEffect(() => {
    const sync = () => {
      const now = memory.get();
      if (now === null || now.position !== position) return;
      const item = items.find((one) => one.key === now.item.key);
      if (item === undefined) return memory.set(null);
      const next = openRef.current(item, now.pinned);
      if (next !== null) memory.set({ ...next, workspace: now.workspace });
    };
    sync();
    window.addEventListener("resize", sync);
    const scroller =
      position === "left" ? row.current?.closest("[data-taskbar-left]") : null;
    scroller?.addEventListener("scroll", sync);
    return () => {
      window.removeEventListener("resize", sync);
      scroller?.removeEventListener("scroll", sync);
    };
  }, [items, memory, position]);
  // 단추 줄이 내려가면(workspace를 옮긴다) pin하지 않은 popup은 닫고, pin한 popup은 그대로 둔다.
  useEffect(() => {
    const anchor = row.current;
    return () => {
      const now = memory.get();
      if (now === null || now.position !== position || now.anchor !== anchor)
        return;
      memory.set(now.pinned ? { ...now, anchor: null } : null);
    };
  }, [memory, position, items.length > 0]);
  if (items.length === 0) return null;
  return (
    <div
      ref={row}
      className={styles.tray}
      role="group"
      aria-label={t("shell.label.tray")}
      data-tray=""
    >
      {items.map((item) => (
        <Tooltip key={item.key} content={item.title}>
          <button
            ref={(node) => {
              if (node === null) buttons.current.delete(item.key);
              else buttons.current.set(item.key, node);
            }}
            type="button"
            className={styles.item}
            aria-label={
              item.text === undefined
                ? item.title
                : t("shell.label.tray-item", {
                    title: item.title,
                    text: item.text,
                  })
            }
            aria-expanded={open?.item.key === item.key}
            data-tray-item={item.app}
            onClick={() => {
              // pin한 popup은 자기 항목으로만 닫는다. 다른 항목은 눌러도 바꾸지 않는다.
              if (open?.item.key === item.key) memory.set(null);
              else if (open?.pinned !== true) memory.set(opened(item, false));
            }}
          >
            <AppTabIcon app={item.app} machine={null} />
            {item.text === undefined || iconOnly ? null : (
              <span className={styles.text} data-tone={item.tone}>
                {item.text}
              </span>
            )}
          </button>
        </Tooltip>
      ))}
      {shared === null ? <TrayPopupLayer memory={own} /> : null}
    </div>
  );
}

interface TrayHostProps {
  off: readonly ContributionPick[];
  order: readonly ContributionPick[];
  positions?: readonly TrayPositionPick[];
  side: "above" | "below";
  position: TrayPosition;
  workspace: { kind: "home" | "project" | "app"; id: string; machine: string };
  launchers: TrayLaunchers;
  taskbar: boolean;
}

export function TrayHost({
  off,
  order,
  positions = [],
  side,
  position,
  workspace,
  launchers,
  taskbar,
}: TrayHostProps): ReactNode {
  const itemPosition = (item: SlotRegistration): TrayPosition =>
    item.owner.kind === "app"
      ? trayPositionOf(
          { app: item.owner.app, contribution: item.contribution },
          item.position ?? "right",
          positions,
        )
      : (item.position ?? "right");
  const registrations = useSlot("shell.tray").filter(
    (item) => itemPosition(item) === position,
  );
  const values = useTrayValues();
  return (
    <div className={styles.tray} data-tray-position={position}>
      {!taskbar
        ? null
        : registrations
            .filter((item) => item.owner.kind === "plugin")
            .map((registration) => (
              <SlotItem
                key={itemKey(registration)}
                registration={registration}
                props={{ workspace, launchers, Button: TrayLauncherButton }}
              />
            ))}
      <Tray
        items={trayItems(off, order, registrations, values)}
        side={side}
        position={position}
        iconOnly={side === "below"}
      />
    </div>
  );
}
