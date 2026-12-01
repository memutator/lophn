// agy 대화 안 widget(`<agent-embed>`) 줄의 shell renderer와 main 사이 경계. 줄은 그 widget file을 봉한 view로 열고 닫고,
// view 안에서 누른 http/https link를 main이 알려 준다. 내용 높이는 guest가 `<webview>`의 ipc-message로 올린다.
// main·preload·renderer가 함께 부르므로 import는 zod뿐이다. main tsc는 protocol을 보지 않으므로 id 규칙은 사본이다.
import { z } from "zod";

const ULID = "[0-7][0-9a-hjkmnp-tv-z]{25}";
const noControl = (value: string) => !/\p{Cc}/u.test(value);

export const HARNESS_WIDGET_OPEN_CHANNEL = "shell:harness-widget-open";
export const HARNESS_WIDGET_CLOSE_CHANNEL = "shell:harness-widget-close";
// main → renderer push.
export const HARNESS_WIDGET_EVENT_CHANNEL = "shell:harness-widget-event";
// guest → host(`sendToHost`). 값은 `readContentSize`가 읽는 {width, height}다.
export const HARNESS_WIDGET_SIZE_CHANNEL = "harness-widget:size";

/** `terminal`은 그 harness GUI 대화가 선 탭(`trm_…`)이고 `path`는 그 대화의 `widgets`에 있는 file이다. `machine`이 있으면 그 컴퓨터의 탭이다. */
export const harnessWidgetOpenSchema = z
  .object({
    terminal: z.string().regex(/^trm_[A-Za-z0-9_-]{1,80}$/),
    path: z.string().min(1).max(4096).refine(noControl),
    machine: z
      .string()
      .regex(new RegExp(`^mch_${ULID}$`))
      .optional(),
  })
  .strict();

export const harnessWidgetCloseSchema = z
  .object({ view_session: z.string().min(1).refine(noControl) })
  .strict();

export const harnessWidgetStateSchema = z
  .object({
    view_session: z.string().min(1).refine(noControl),
    // renderer가 <webview src>에 그대로 넣는 주소다.
    src: z.string(),
    // [Open]이 artifact 탭으로 열 file(agy 대화 폴더 안으로 푼 realpath). 다른 컴퓨터의 widget이면 빈 글이다.
    file: z.string(),
  })
  .strict();

// open-link: 사용자 입력 직후 view에서 누른 http/https link. renderer가 browser 탭으로 연다.
export const harnessWidgetEventSchema = z
  .object({
    kind: z.literal("open-link"),
    view_session: z.string().min(1).refine(noControl),
    url: z.string(),
  })
  .strict();

export type HarnessWidgetOpen = z.infer<typeof harnessWidgetOpenSchema>;
export type HarnessWidgetClose = z.infer<typeof harnessWidgetCloseSchema>;
export type HarnessWidgetState = z.infer<typeof harnessWidgetStateSchema>;
export type HarnessWidgetEvent = z.infer<typeof harnessWidgetEventSchema>;

/** main이 IPC로 돌려주는 모양(`ArtifactReply`와 같다). */
export type HarnessWidgetReply<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      error: {
        code:
          | "invalid_input"
          | "forbidden"
          | "not_found"
          | "unavailable"
          | "internal";
        message: string;
      };
    };

/** shell preload의 widget API(window.lophnHarnessWidget). 거절은 code만 실은 Error다. */
export interface LophnHarnessWidgetApi {
  open(input: HarnessWidgetOpen): Promise<HarnessWidgetState>;
  close(input: HarnessWidgetClose): Promise<null>;
  subscribeEvent(listener: (event: HarnessWidgetEvent) => void): () => void;
}
