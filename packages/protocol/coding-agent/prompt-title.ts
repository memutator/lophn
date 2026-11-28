// `lophn spawn`·workflow step으로 연 session의 첫 prompt는 `<lophn-call …>`·`<lophn-step …>` 봉투로 싸여 있어, 첫 줄을 제목으로
// 쓰면 탭마다 같은 tag만 보인다. 봉투를 벗긴 본문의 첫 줄이다. 끝이 잘려 닫는 tag가 없는 글도 받는다.
const ENVELOPE_OPEN = /^<lophn-[a-z]+(?: [a-z_]+="[^"]*")*>/;

export function promptTitleLine(text: string): string | null {
  let body = text.trim();
  while (ENVELOPE_OPEN.test(body))
    body = body.replace(ENVELOPE_OPEN, "").trim();
  return (
    body
      .replace(/&lt;(\/?)lophn-/g, "<$1lophn-")
      .split(/\r?\n/)
      .map((one) => one.trim())
      .find((one) => one !== "" && !/^<\/lophn-[a-z]+>$/.test(one)) ?? null
  );
}
