// agy widget view의 요청을 답한다. 이 partition이 답하는 것은 두 가지뿐이다: 등록된 host의 `widget.html`(core에서 받은 bytes)과
// 고정한 Tailwind URL 하나(품은 file). 그 밖의 `https` 요청과 scheme path는 모두 거절이다(404). 바깥 network 자체는
// 죽은 proxy가 막는다(`artifact/session.ts`).
import { TAILWIND_TYPE, TAILWIND_URL } from "./tailwind.ts";

export const WIDGET_SCHEME = "lophn-widget";
export const WIDGET_PARTITION = "persist:lophn-harness-widget";
export const WIDGET_PATH = "/widget.html";

// 연 widget 안의 script와 style은 widget이 쓴 inline이라 허용하고, 불러올 수 있는 바깥은 Tailwind 한 URL뿐이다.
const CSP = [
  "default-src 'none'",
  `script-src 'self' 'unsafe-inline' ${TAILWIND_URL}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join("; ");

const headers = (type: string, policy: string) => ({
  "content-type": type,
  "cache-control": "no-store",
  "x-dns-prefetch-control": "off",
  "content-security-policy": policy,
});

export function createWidgetServer(deps: {
  /** 등록된 host의 widget file. 없으면 undefined다. */
  htmlOf(host: string): Uint8Array | undefined;
  tailwind(): Promise<Uint8Array<ArrayBuffer> | null>;
}): (request: Request) => Promise<Response> {
  const notFound = () =>
    new Response("Not found", {
      status: 404,
      headers: headers("text/plain; charset=utf-8", "default-src 'none'"),
    });

  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405 });
    }
    const head = request.method === "HEAD";
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return notFound();
    }
    if (url.protocol === "https:") {
      if (url.href !== TAILWIND_URL) return notFound();
      const body = await deps.tailwind();
      if (body === null) return notFound();
      return new Response(head ? null : body, {
        status: 200,
        headers: headers(TAILWIND_TYPE, "default-src 'none'"),
      });
    }
    if (url.protocol !== `${WIDGET_SCHEME}:` || url.pathname !== WIDGET_PATH) {
      return notFound();
    }
    const html = deps.htmlOf(url.hostname);
    if (html === undefined) return notFound();
    return new Response(head ? null : new Uint8Array(html), {
      status: 200,
      headers: headers("text/html; charset=utf-8", CSP),
    });
  };
}
