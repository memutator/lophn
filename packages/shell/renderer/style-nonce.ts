// shell-protocol.ts가 HTML 응답마다 넣어 주는 style CSP nonce를 읽어 JS가 만드는 `<style>`에 단다.
// HTML 문자열 삽입(innerHTML 등)의 `<style>`에는 붙지 않아 CSP 차단을 유지하면서 xterm·Radix·CodeMirror의
// `<style>`이 CSP 오류 없이 적용되게 한다.

const installed = new WeakSet<Document>();

export function hasStyleNonce(doc: Document): boolean {
  return installed.has(doc);
}

export function installStyleNonce(doc: Document = document): boolean {
  if (installed.has(doc)) return true;
  const meta = doc.querySelector<HTMLMetaElement>(
    'meta[name="lophn-style-nonce"]',
  );
  const nonce = meta?.content.trim();
  if (!nonce) return false;
  meta?.remove();
  installed.add(doc);
  const create = doc.createElement.bind(doc);
  doc.createElement = ((tagName: string, options?: ElementCreationOptions) => {
    const element = create(tagName, options);
    if (tagName.toLowerCase() === "style") {
      element.setAttribute("nonce", nonce);
    }
    return element;
  }) as typeof doc.createElement;
  return true;
}
