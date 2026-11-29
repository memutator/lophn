import {
  HARNESS_WIDGET_CLOSE_CHANNEL,
  HARNESS_WIDGET_EVENT_CHANNEL,
  HARNESS_WIDGET_OPEN_CHANNEL,
  type HarnessWidgetReply,
  type HarnessWidgetState,
  harnessWidgetEventSchema,
  type LophnHarnessWidgetApi,
} from "../ipc/harness-widget.ts";
import type { ViewsTransport } from "./views-api.ts";

// 거절은 code만 싣는다. contextBridge가 Error의 다른 property를 넘기지 않는다.
async function call<T>(
  transport: ViewsTransport,
  channel: string,
  input: unknown,
): Promise<T> {
  let reply: HarnessWidgetReply<T>;
  try {
    reply = (await transport.invoke(channel, input)) as HarnessWidgetReply<T>;
  } catch {
    throw new Error("unavailable");
  }
  if (!reply.ok) throw new Error(reply.error.code);
  return reply.value;
}

export function createHarnessWidgetApi(
  transport: ViewsTransport,
): LophnHarnessWidgetApi {
  return Object.freeze({
    open: (input) =>
      call<HarnessWidgetState>(transport, HARNESS_WIDGET_OPEN_CHANNEL, input),
    close: (input) =>
      call<null>(transport, HARNESS_WIDGET_CLOSE_CHANNEL, input),
    subscribeEvent: (listener) => {
      const callback = (_event: unknown, payload: unknown) => {
        const parsed = harnessWidgetEventSchema.safeParse(payload);
        if (parsed.success) listener(parsed.data);
      };
      transport.on(HARNESS_WIDGET_EVENT_CHANNEL, callback);
      return () =>
        transport.removeListener(HARNESS_WIDGET_EVENT_CHANNEL, callback);
    },
  } satisfies LophnHarnessWidgetApi);
}
