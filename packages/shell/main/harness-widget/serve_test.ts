// widget view의 partition이 답하는 것은 자기 `widget.html`과 고정한 Tailwind URL 하나뿐이다. 깨지면 widget의 script가 바깥
// URL을 부르거나(다른 `https` 응답) 다른 widget·scheme path의 file을 읽는다.
import assert from "node:assert/strict";
import { test } from "node:test";

import { createWidgetServer, WIDGET_SCHEME } from "./serve.ts";
import { TAILWIND_URL } from "./tailwind.ts";

const html = new TextEncoder().encode("<p>mine</p>");
const tailwind = new TextEncoder().encode("/*tailwind*/");

const serve = createWidgetServer({
  htmlOf: (host) => (host === "w-mine" ? html : undefined),
  tailwind: () => Promise.resolve(tailwind),
});
const get = (url: string, method = "GET") =>
  serve(new Request(url, { method }));

test("the widget view answers its own widget.html and the pinned Tailwind URL only", async () => {
  const own = await get(`${WIDGET_SCHEME}://w-mine/widget.html?mount=1`);
  assert.equal(own.status, 200);
  assert.equal(await own.text(), "<p>mine</p>");
  const csp = own.headers.get("content-security-policy") ?? "";
  // 쓰는 directive 전부다. default-src가 none이라 frame·object·worker·media는 모두 막히고, script는 Tailwind 한 URL만 바깥이다.
  assert.equal(
    csp,
    [
      "default-src 'none'",
      `script-src 'self' 'unsafe-inline' ${TAILWIND_URL}`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
    ].join("; "),
  );
  assert.equal(
    (await get(`${WIDGET_SCHEME}://w-mine/widget.html`, "HEAD")).status,
    200,
  );

  const script = await get(TAILWIND_URL);
  assert.equal(script.status, 200);
  assert.equal(await script.text(), "/*tailwind*/");

  for (const url of [
    `${WIDGET_SCHEME}://w-other/widget.html`,
    `${WIDGET_SCHEME}://w-mine/other.html`,
    `${WIDGET_SCHEME}://w-mine/widget.html/../x`,
    `${WIDGET_SCHEME}://w-mine/`,
    "lophn-artifact://w-mine/widget.html",
    "https://www.gstatic.com/antigravity/web/dev/other.js",
    `${TAILWIND_URL}?x=1`,
    "https://example.com/tailwindcss.min.js",
    "http://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js",
  ]) {
    assert.equal((await get(url)).status, 404, url);
  }
  assert.equal(
    (await get(`${WIDGET_SCHEME}://w-mine/widget.html`, "POST")).status,
    405,
  );
});
