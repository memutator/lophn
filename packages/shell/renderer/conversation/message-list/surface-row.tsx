// 대화 안 surface 줄. agent 답의 `ui_surface` part 하나를 SurfaceView로 그린다. 잠금과 마지막 판은 이 화면이 ACP 항목에서
// 셈한 `ThreadView.surfaces`(`surfaceStates`)가 정하고, core 검사(`conflict`)와 같은 규칙이다. 옛 판은 접힌 한 줄이고
// 누르면 그 자리에 잠긴 판을 편다. provider가 없으면(gallery의 본문 조각) 모든 판이 잠긴다.
import { LOPHN_LOCALE, t } from "@lophn/i18n";
import { Icon } from "@lophn/ui/primitives";
import { iconPixels } from "@lophn/ui/shared";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  KIT_CATALOG,
  surfaceImageSources,
} from "../../../../protocol/a2ui/mod.ts";
import { commonIcons } from "../../icons/mod.ts";
import { Slot } from "../../plugins/slot.tsx";
import {
  type SurfaceAction,
  type SurfaceComponentProps,
  SurfaceView,
} from "../../surface/surface-view.tsx";
import type { BodyPart, ThreadView } from "../agent-tab-source.ts";
import { useDesktopParts } from "../desktop-parts.ts";
import styles from "./message-body.module.css";

export interface SurfaceRows {
  /** surface마다 마지막 판과 답한 판. */
  readonly surfaces: ThreadView["surfaces"];
  /** 단추를 눌렀다. 대화로 보내는 길은 host가 정한다. */
  readonly act: (action: SurfaceAction) => void;
  /** message 그림의 blob hash로 읽을 수 있는 주소. */
  readonly imageUrl: (sha256: string) => Promise<string | null>;
  readonly openUrl: (url: string) => void;
  readonly now: () => number;
  /** archive한 session이나 자식 대화처럼 답할 수 없는 대화. */
  readonly readOnly: boolean;
  /** 방금 누른 단추의 판(`<surface>:<revision>`). 대화에 그 사람 메시지가 오기 전에 두 번 누르지 않게 잠근다. */
  readonly pending: ReadonlySet<string>;
}

const Rows = createContext<SurfaceRows | null>(null);
export const SurfaceRowsProvider = Rows.Provider;
export const useSurfaceRows = (): SurfaceRows | null => useContext(Rows);

const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

type SurfacePart = Extract<BodyPart, { kind: "ui_surface" }>;

/** 판이 쓰는 message 그림을 미리 읽는다. `SurfaceView`의 `imageUrl`은 sync라 읽은 주소를 map으로 쥔다. */
function useImageUrls(
  messages: SurfacePart["surface"]["messages"],
  read: SurfaceRows["imageUrl"] | undefined,
): (sha256: string) => string | null {
  const [loaded, setLoaded] = useState<{
    read: SurfaceRows["imageUrl"];
    urls: ReadonlyMap<string, string>;
  }>();
  const sources = useMemo(() => surfaceImageSources(messages), [messages]);
  useEffect(() => {
    if (read === undefined) return;
    let live = true;
    for (const source of sources) {
      void read(source).then((url) => {
        if (live && url !== null) {
          setLoaded((known) => ({
            read,
            urls: new Map(known?.read === read ? known.urls : []).set(
              source,
              url,
            ),
          }));
        }
      });
    }
    return () => {
      live = false;
    };
  }, [read, sources]);
  return useCallback(
    (source) =>
      (loaded?.read === read ? loaded?.urls.get(source) : undefined) ?? null,
    [read, loaded],
  );
}

function renderComponent(props: SurfaceComponentProps, fallback: ReactNode) {
  return (
    <Slot
      name="conversation.surface_component"
      slotKey={`${props.catalog}/${props.component}`}
      props={props}
      fallback={fallback}
    />
  );
}

export function SurfaceRow({ part }: { part: SurfacePart }): ReactElement {
  const rows = useSurfaceRows();
  const AppComponent = useDesktopParts()?.AppComponent;
  const { surface } = part;
  const status = rows?.surfaces.get(surface.surface_id);
  const earlier =
    status !== undefined && status.latest.revision > surface.revision;
  const [open, setOpen] = useState(false);
  const imageUrl = useImageUrls(surface.messages, rows?.imageUrl);
  const nothing = useCallback(() => {}, []);
  const locked =
    rows === null ||
    rows.readOnly ||
    earlier ||
    status === undefined ||
    status.answered.has(surface.revision) ||
    rows.pending.has(`${surface.surface_id}:${surface.revision}`);
  const view = (
    <SurfaceView
      surface={surface}
      catalog={KIT_CATALOG}
      locked={locked}
      locale={LOPHN_LOCALE}
      timeZone={TIME_ZONE}
      now={rows?.now ?? Date.now}
      imageUrl={imageUrl}
      onAction={rows?.act ?? nothing}
      onOpenUrl={rows?.openUrl ?? nothing}
      renderComponent={renderComponent}
      {...(AppComponent && {
        renderApp: (ref) => (
          <AppComponent
            {...ref}
            surface={surface.surface_id}
            revision={surface.revision}
            locked={locked}
          />
        ),
      })}
    />
  );
  if (!earlier) return <div data-surface-row="">{view}</div>;
  return (
    <div className={styles.reasoning} data-surface-row="" data-earlier="">
      <button
        type="button"
        className={styles.reasoningHead}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span>
          {t("conversation.label.surface-earlier", {
            revision: surface.revision,
          })}
        </span>
        <Icon
          icon={open ? commonIcons.collapse : commonIcons.expand}
          pixels={iconPixels("small")}
        />
      </button>
      {open ? view : null}
    </div>
  );
}
