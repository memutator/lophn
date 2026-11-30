// 창 몸통(title bar 아래, 양쪽 sidebar 포함) 위에 뜨는 float 패널들. 접힌 것은 호출자가 목록에서 빼고(작업 표시줄이나 tab 줄
// 끝의 chip), 여기에는 펴진 것만 온다. 이동·resize는 놓을 때만 onRect로 올리고 끄는 동안은 미리보기다.
// 고정 안 한 패널은 그 패널 밖을 누르면 접힌다(onOutside). 고정한 패널은 늘 위에 남는다.
import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { t } from "@lophn/i18n";
import { type FloatEdge, FloatPanel, Tooltip } from "@lophn/ui/overlay";
import { IconButton, IconToggle } from "@lophn/ui/primitives";

import {
  HeadControls,
  HeadSlotScope,
  useHeadSlot,
} from "../app-frame/app-tab-head.tsx";
import { ViewLayerProvider } from "../app-frame/webview-host.tsx";
import { shellIcons } from "../icons/mod.ts";
import type { SessionDot } from "../parts/agent-session/activity.ts";
import { OwnerMark } from "../parts/agent-session/owner.tsx";
import { startPointerDrag } from "../workspace/drag.ts";
import {
  clampFloatRect,
  type FloatArea,
  type FloatRect,
  movedRect,
  resizedRect,
} from "../workspace/model.ts";
import styles from "./float-layer.module.css";
import { type StripTab, TabStrip } from "./tab-strip.tsx";

export interface FloatEntry {
  /** 보이는 tab의 key. */
  readonly key: string;
  /** 이름을 바꿀 수 있는 탭(탭 줄에서 두 번 눌러 고친다). */
  readonly renamable?: boolean;
  /** 패널 하나를 가리키는 key. stack이면 stack id라 보이는 탭을 바꿔도 패널(자리·끄는 중 미리보기)이 그대로다. 없으면 key다. */
  readonly panel?: string;
  /** float stack의 구성원(온 순서, 보이는 탭 포함). 둘 이상이면 bar 아래 탭 줄을 그린다. 고르면 onRaise(그 key)다. */
  readonly stack?: readonly StripTab[];
  readonly title: string;
  readonly icon: ReactNode;
  readonly dot?: SessionDot | null;
  /** 탭의 주인 session. 제목 앞에 주인 avatar와 이름이 선다. 없으면 사람의 탭이다. */
  readonly owner?: string;
  /** layer(stage) 왼쪽 위 기준 CSS px. */
  readonly rect: FloatRect;
  /** 고정(always on top). */
  readonly pinned: boolean;
  /** 이 패널을 지금 desk로 내릴 수 없다(다른 workspace의 workspace 전용 탭). dock 단추와 bar 더블클릭이 없다. */
  readonly noDock?: boolean;
  /** 본문이 앱 화면이면 true. 앱이 useTabHead로 올린 머리 줄을 이 패널의 bar에 그린다. */
  readonly appHead?: boolean;
  readonly body: ReactNode;
}

export interface FloatLayerProps {
  /** 층 root. 호출자가 같은 ref로 크기를 재서 새 패널의 자리도 정한다. */
  layerRef: RefObject<HTMLDivElement | null>;
  /** layerRef의 크기. 못 쟀거나 0이면 undefined이고 패널을 그리지 않는다. */
  area: FloatArea | undefined;
  /** 아래에서 위 순서. 마지막이 맨 위(active)다. */
  floats: readonly FloatEntry[];
  onRaise: (key: string) => void;
  onRect: (key: string, rect: FloatRect) => void;
  onMinimize: (key: string) => void;
  /** 없으면 dock 단추와 bar 더블클릭이 없다. */
  onDock?: (key: string) => void;
  onClose: (key: string) => void;
  onPin: (key: string, pinned: boolean) => void;
  /** 탭 줄의 탭 menu(오른쪽 클릭). */
  onMenu?: (key: string, at: { x: number; y: number }) => void;
  /** 이름을 고치는 중인 탭과 그 입력. 탭 줄과 같다. */
  renaming?: string | null;
  onRenaming?: (key: string | null) => void;
  onRename?: (key: string, name: string | null) => void;
  /** 패널 밖을 눌렀다. 누른 곳이 어느 패널 안이면 그 key다(그 패널은 남는다). */
  onOutside: (inside: string | undefined) => void;
}

// 패널에서 연 menu·dialog(portal이라 패널 DOM 밖)와 float chip 묶음은 "밖"이 아니다. chip은 누르면 그
// 패널을 접고 펴는 자리라 여기서 먼저 접으면 다시 펴진다.
const NOT_OUTSIDE =
  "[data-radix-popper-content-wrapper], [role=dialog], [role=menu], [role=listbox], [data-float-chips]";

function useOutsidePress(onOutside: (inside: string | undefined) => void) {
  const latest = useRef(onOutside);
  latest.current = onOutside;
  useEffect(() => {
    // 누른 곳(어느 패널 안이면 그 key). 밖이 아니면 null이다.
    const insideOf = (event: Event): { inside: string | undefined } | null => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null || target.closest(NOT_OUTSIDE)) return null;
      return {
        inside:
          target.closest<HTMLElement>("[data-float-key]")?.dataset.floatKey,
      };
    };
    // 접기는 손을 뗄 때 한다. 그 사이 탭이나 sidebar 줄을 끌었으면(tab-drag의 `data-tab-dragging`) 접지 않는다: 끌어 놓을 패널이
    // 누르자마자 접혀 사라지지 않게 한다.
    let pressed: { inside: string | undefined } | null = null;
    const down = (event: Event) => {
      pressed = insideOf(event);
    };
    const up = () => {
      const was = pressed;
      pressed = null;
      if (was === null) return;
      if (document.documentElement.dataset.tabDragging !== undefined) return;
      latest.current(was.inside);
    };
    const cancel = () => {
      pressed = null;
    };
    // <webview> 안의 click은 embedder로 오지 않고, webview 그릇이 그 자리에 focusin을 대신 쏜다(isTrusted가 false).
    // 사람이 옮긴 진짜 focus는 pointer가 이미 봤고, 코드가 옮긴 focus로는 접지 않는다.
    const webviewFocus = (event: Event) => {
      if (event.isTrusted) return;
      const hit = insideOf(event);
      if (hit !== null) latest.current(hit.inside);
    };
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up, true);
    document.addEventListener("pointercancel", cancel, true);
    document.addEventListener("focusin", webviewFocus, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up, true);
      document.removeEventListener("pointercancel", cancel, true);
      document.removeEventListener("focusin", webviewFocus, true);
    };
  }, []);
}

/** float 층과 같은 자리(title bar 아래 창 몸통)의 빈 상자. 새 패널의 rect 기준인 그 크기를 잰다. */
export function FloatArea({
  areaRef,
}: {
  areaRef: RefObject<HTMLDivElement | null>;
}) {
  return <div ref={areaRef} className={styles.layer} data-float-area="" />;
}

export function FloatLayer(props: FloatLayerProps) {
  const { area } = props;
  useOutsidePress(props.onOutside);
  // raise가 요소를 재배열하면 안의 focus와 scroll(terminal, editor)이 날아가므로 key 순으로 고정하고 z-index로 쌓는다.
  const ordered = props.floats
    .map((float, index) => ({ float, layer: index + 1 }))
    .sort((a, b) =>
      (a.float.panel ?? a.float.key) < (b.float.panel ?? b.float.key) ? -1 : 1,
    );
  return (
    <div ref={props.layerRef} className={styles.layer} data-floats="">
      {area === undefined
        ? null
        : ordered.map(({ float, layer }) => (
            <FloatEntryView
              key={float.panel ?? float.key}
              {...props}
              float={float}
              area={area}
              layer={layer}
              active={layer === props.floats.length}
            />
          ))}
    </div>
  );
}

function FloatEntryView({
  float,
  area,
  layer,
  active,
  onRaise,
  onRect,
  onMinimize,
  onDock: dockAll,
  onClose,
  onPin,
  onMenu,
  renaming,
  onRenaming,
  onRename,
}: FloatLayerProps & {
  float: FloatEntry;
  area: FloatArea;
  layer: number;
  active: boolean;
}) {
  // 이동·resize 중 미리보기. 저장된 rect는 건드리지 않고 그릴 때만 가둔다.
  const [preview, setPreview] = useState<FloatRect | null>(null);
  const [head, setHead] = useHeadSlot();
  const base = clampFloatRect(float.rect, area);
  const rect = preview ?? base;

  const drag = (
    event: PointerEvent<HTMLElement>,
    next: (dx: number, dy: number) => FloatRect,
  ) => {
    let last: FloatRect | null = null;
    startPointerDrag(event, {
      move: (dx, dy) => {
        last = next(dx, dy);
        setPreview(last);
      },
      finish: (outcome) => {
        setPreview(null);
        if (outcome.type === "drag-end" && last !== null) {
          onRect(float.key, last);
        }
      },
    });
  };

  const action = (
    id: string,
    icon: (typeof shellIcons)[keyof typeof shellIcons],
    label: string,
    run: () => void,
  ) => (
    <Tooltip content={label}>
      <IconButton
        icon={icon}
        label={label}
        size="sm"
        data-float-action={id}
        onClick={run}
      />
    </Tooltip>
  );

  const onDock = float.noDock === true ? undefined : dockAll;
  const pinLabel = t(
    float.pinned ? "shell.button.float-unpin" : "shell.button.float-pin",
  );

  return (
    <div
      className={styles.slot}
      data-float-key={float.key}
      // 층 L의 패널은 --z-sticky + 2L이다. 그 사이 +1에 floated 화면의 <webview>가 온다(app-frame/webview-host).
      style={{ zIndex: `calc(var(--z-sticky) + ${layer * 2})` }}
    >
      <FloatPanel
        title={float.title}
        // bar는 title bar와 같은 탭 줄이다. 탭 하나여도 같고 stack이면 구성원이 다 선다. 탭에는 kind 아이콘만 두고, 주인 agent는
        // 창 틀의 desk 단추 자리(탭 줄 앞)에 avatar와 이름으로 한 번 선다.
        {...(float.owner === undefined
          ? {}
          : {
              icon: (
                <span className={styles.owner}>
                  <OwnerMark owner={float.owner} named />
                </span>
              ),
            })}
        tabs={
          <TabStrip
            inFloat
            entries={(
              float.stack ?? [
                {
                  key: float.key,
                  title: float.title,
                  icon: float.icon,
                  ...(float.dot === undefined ? {} : { dot: float.dot }),
                  ...(float.renamable === true ? { renamable: true } : {}),
                },
              ]
            ).map((tab) => ({ key: tab.key, tabs: [withoutOwner(tab)] }))}
            selected={float.key}
            minimized={[]}
            floating={[]}
            onSelect={onRaise}
            onClose={onClose}
            {...(onMenu === undefined ? {} : { onMenu })}
            renaming={renaming ?? null}
            {...(onRenaming === undefined ? {} : { onRenaming })}
            {...(onRename === undefined ? {} : { onRename })}
            onToggleFloat={() => {}}
          />
        }
        badge={
          // 제목과 단추 사이의 남는 자리. 앱의 머리 줄이 좁으면 먼저 줄어든다.
          float.appHead ? (
            <span className={styles.head}>
              <HeadControls spec={head} />
            </span>
          ) : null
        }
        x={rect.x}
        y={rect.y}
        width={rect.width}
        height={rect.height}
        active={active}
        onRaise={() => onRaise(float.key)}
        onMoveStart={(event) =>
          drag(event, (dx, dy) => movedRect(base, dx, dy, area))
        }
        onBarDoubleClick={onDock && (() => onDock(float.key))}
        onResizeStart={(edge: FloatEdge, event) =>
          drag(event, (dx, dy) => resizedRect(base, edge, dx, dy, area))
        }
        actions={
          <>
            <Tooltip content={pinLabel}>
              <IconToggle
                icon={shellIcons.pin}
                label={pinLabel}
                size="sm"
                pressed={float.pinned}
                data-float-action="pin"
                onClick={() => onPin(float.key, !float.pinned)}
              />
            </Tooltip>
            {action(
              "minimize",
              shellIcons.minimize,
              t("shell.button.float-minimize"),
              () => onMinimize(float.key),
            )}
            {onDock === undefined
              ? null
              : action(
                  "dock",
                  shellIcons.dock,
                  t("shell.button.float-dock"),
                  () => onDock(float.key),
                )}
            {action(
              "close",
              shellIcons.close,
              t("shell.button.float-close"),
              () => onClose(float.key),
            )}
          </>
        }
      >
        <ViewLayerProvider value={layer}>
          <div className={styles.body}>
            {float.appHead ? (
              <HeadSlotScope set={setHead}>{float.body}</HeadSlotScope>
            ) : (
              float.body
            )}
          </div>
        </ViewLayerProvider>
      </FloatPanel>
    </div>
  );
}

// float bar의 탭은 kind 아이콘만 둔다. 주인은 bar 머리에 한 번 선다.
function withoutOwner(tab: StripTab): StripTab {
  const { owner, ...rest } = tab;
  return rest;
}
