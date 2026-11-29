// agy가 대화마다 artifact를 쓰는 폴더(`<home>/.gemini/antigravity-cli/brain/<대화>/`)의 규칙 하나. core(agent-embed·widget_read)와
// shell main(artifact file source의 Tailwind·테마 변수)이 같이 쓴다. 순수 함수이고 IO가 없다: `brain`은 호출하는 쪽이 이미
// 정한(realpath를 거친) brain 폴더다. 두 구분자(`/`, `\`)를 모두 구분자로 본다.
export const AGY_BRAIN_SEGMENTS = [
  ".gemini",
  "antigravity-cli",
  "brain",
] as const;

/** agy conversation id로 쓸 수 있는 글인가. 비었거나 `.`·`..`이거나 구분자가 있으면 아니다. */
export function isAgyConversation(conversation: string): boolean {
  return (
    conversation !== "" &&
    conversation !== "." &&
    conversation !== ".." &&
    !/[\\/\0]/.test(conversation)
  );
}

/** `path`가 `brain/<대화>/…` 안인가. brain 자신, 접두만 같은 형제(`brain-evil`), `..` 마디가 있는 것은 아니다. */
export function insideAgyFolder(brain: string, path: string): boolean {
  if (!path.startsWith(brain)) return false;
  const rest = path.slice(brain.length);
  if (!/^[\\/]/.test(rest)) return false;
  const parts = rest.split(/[\\/]/).slice(1);
  return (
    isAgyConversation(parts[0] ?? "") &&
    !parts.some((part) => part === ".." || part === ".")
  );
}
