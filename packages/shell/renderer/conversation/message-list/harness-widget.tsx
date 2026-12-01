// 대화 안 agy widget 줄. agy가 답에 낸 `<agent-embed>`의 html file 하나를 봉한 view(`lophn-widget:`, 폴더 밖 읽기와 바깥 network
// 없음)로 그린다. 높이는 guest가 알린 내용 높이와 상한(줄이 놓인 칸 폭이 960px 이상이면 800px, 아니면 450px) 가운데 작은 것이고,
// 내용이 더 길면 줄 안에서 scroll한다. [Open]은 늘 오른쪽 끝에 있고 그 file을 artifact 탭으로 연다. 보기만 하고 누른 것은
// agent에게 돌아가지 않는다(A2UI surface가 아니다). desktop 창이 아니면 한 줄 글이다.
import { t } from "@lophn/i18n";
import { Button } from "@lophn/ui/primitives";
import {
  createContext,
  type ReactElement,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { readContentSize } from "../../../ipc/app-content-size.ts";
import {
  HARNESS_WIDGET_SIZE_CHANNEL,
  type HarnessWidgetState,
  type LophnHarnessWidgetApi,
} from "../../../ipc/harness-widget.ts";
import {
  useViewLayer,
  useWebviewHost,
  useWebviewSlot,
} from "../../app-frame/webview-host.tsx";
import { useScopeMachine } from "../../desktop/machines/scope.tsx";
import { fileNameOf } from "../../editor/model.ts";
import type { BodyPart } from "../agent-tab-source.ts";
import { useDesktopParts } from "../desktop-parts.ts";
import styles from "./harness-widget.module.css";
import { useSurfaceRows } from "./surface-row.tsx";

// agy의 generative UI skill이 말하는 inline 상한이다. 좁은 칸 450px, 넓은 칸 800px.
const NARROW_CAP = 450;
const WIDE_CAP = 800;
const WIDE_FROM = 960;
// guest가 높이를 알리기 전(과 view가 없는 gallery)에 비워 두는 높이.
const PLACEHOLDER = 160;

/** 그 widget이 든 대화. 이 줄이 core에서 file을 받는 데 쓴다. AgentView가 둔다. */
const SessionContext = createContext<string | null>(null);
export const HarnessWidgetSessionProvider = SessionContext.Provider;

const apiOf = (): LophnHarnessWidgetApi | undefined =>
  (globalThis as { lophnHarnessWidget?: LophnHarnessWidgetApi })
    .lophnHarnessWidget;

type WidgetPart = Extract<BodyPart, { kind: "harness_widget" }>;

export function HarnessWidgetRow({
  part,
  onOpenFile,
}: {
  part: WidgetPart;
  onOpenFile?: ((path: string) => void) | undefined;
}): ReactElement {
  const title = part.title ?? fileNameOf(part.path);
  const desktop = useDesktopParts();
  if (desktop === null) {
    return (
      <p className={styles.line} data-harness-widget="">
        {t("conversation.label.widget-unavailable", { title })}
      </p>
    );
  }
  return <DesktopRow part={part} title={title} onOpenFile={onOpenFile} />;
}

function DesktopRow(props: {
  part: WidgetPart;
  title: string;
  onOpenFile: ((path: string) => void) | undefined;
}): ReactElement {
  const { part, title, onOpenFile } = props;
  const session = useContext(SessionContext);
  const machine = useScopeMachine();
  const webviews = useWebviewHost();
  const layer = useViewLayer();
  const openUrl = useSurfaceRows()?.openUrl;
  const api = apiOf();
  const row = useRef<HTMLDivElement | null>(null);
  const region = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<HarnessWidgetState | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const [wide, setWide] = useState(false);

  // 상한은 창이 아니라 줄이 놓인 칸이 정한다(좁은 pane에서도 맞는다).
  useEffect(() => {
    const element = row.current;
    if (element === null) return;
    const measure = () => setWide(element.clientWidth >= WIDE_FROM);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // 줄이 서 있는 동안 view 하나를 연다. 열기 전에 사라지면 늦게 온 view를 바로 닫는다.
  useEffect(() => {
    if (api === undefined || webviews === null || session === null) return;
    let alive = true;
    let opened: string | null = null;
    void api
      .open({
        // 화면의 주소(SessionContext)는 harness GUI 탭이다.
        terminal: session,
        path: part.path,
        ...(machine === null ? {} : { machine }),
      })
      .then(
        (next) => {
          if (alive) {
            opened = next.view_session;
            setState(next);
          } else void api.close({ view_session: next.view_session });
        },
        () => {},
      );
    return () => {
      alive = false;
      setState(null);
      setHeight(null);
      if (opened !== null) {
        webviews.release(opened);
        void api.close({ view_session: opened }).catch(() => {});
      }
    };
  }, [api, webviews, session, machine, part.path]);

  useWebviewSlot({
    host: webviews,
    kind: "artifact",
    enabled: state !== null,
    key: state?.view_session ?? "",
    src: state?.src ?? "",
    ref: region,
    shown: true,
    layer,
  });

  // guest가 올린 내용 높이를 그 `<webview>`의 ipc-message로 받는다. 누른 link는 main이 알려 준다.
  const key = state?.view_session;
  useEffect(() => {
    if (api === undefined || webviews === null || key === undefined) return;
    let element: Element | null = null;
    const onMessage = (event: Event) => {
      const { channel, args } = event as unknown as {
        channel: string;
        args: unknown[];
      };
      if (channel !== HARNESS_WIDGET_SIZE_CHANNEL) return;
      const size = readContentSize(args[0]);
      if (size !== null) setHeight(size.height);
    };
    const offSession = webviews.onSession(key, () => {
      element?.removeEventListener("ipc-message", onMessage);
      element = document.querySelector(`[data-webview-key="${key}"]`);
      element?.addEventListener("ipc-message", onMessage);
    });
    const offEvent = api.subscribeEvent((event) => {
      if (event.view_session === key) openUrl?.(event.url);
    });
    return () => {
      offSession();
      offEvent();
      element?.removeEventListener("ipc-message", onMessage);
    };
  }, [api, webviews, key, openUrl]);

  const cap = wide ? WIDE_CAP : NARROW_CAP;
  const shown = Math.min(height ?? PLACEHOLDER, cap);
  return (
    <section
      ref={row}
      className={styles.widget}
      data-harness-widget=""
      aria-label={title}
    >
      <div className={styles.head}>
        <span className={styles.title}>{title}</span>
        <Button
          size="sm"
          variant="ghost"
          disabled={
            onOpenFile === undefined ||
            machine !== null ||
            state === null ||
            state.file === ""
          }
          onClick={() => {
            // 열린 view의 file만 연다: core가 목록·폴더·일반 file을 본 widget이고 main이 realpath로 푼 path다.
            if (state !== null && state.file !== "") onOpenFile?.(state.file);
          }}
        >
          {t("conversation.button.open-widget")}
        </Button>
      </div>
      <div
        ref={region}
        className={styles.guest}
        style={{ height: `${shown}px` }}
        data-harness-widget-guest=""
      />
    </section>
  );
}
