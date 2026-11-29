import type { JsonObject, JsonValue } from "../base/json-values.ts";

// 단추를 누른 사람 메시지의 보이는 글 한 줄이다. CLI·검색·폰처럼 surface를 모르는 곳도 사람 말로 읽는다.
// desktop과 폰이 같은 함수로 만든다.
export const ACTION_LINE_MAX_CHARS = 200;

const valueText = (value: JsonValue): string =>
  typeof value === "string"
    ? value
    : Array.isArray(value) && value.every((one) => typeof one === "string")
      ? value.join("; ")
      : JSON.stringify(value);

/** "<단추 이름> · key: 값, …"를 200자에서 자른다. */
export function actionLine(input: {
  label: string;
  context: JsonObject;
}): string {
  const label = input.label.trim() === "" ? "Action" : input.label.trim();
  const fields = Object.entries(input.context).map(
    ([key, value]) => `${key}: ${valueText(value)}`,
  );
  const line = (
    fields.length === 0 ? label : `${label} · ${fields.join(", ")}`
  ).replace(/\s+/g, " ");
  const chars = Array.from(line);
  return chars.length <= ACTION_LINE_MAX_CHARS
    ? line
    : `${chars.slice(0, ACTION_LINE_MAX_CHARS - 1).join("")}…`;
}
