import { err, ok, type Result } from "../../base/mod.ts";

// 계정 지정 값(CLI의 `<cred>`, `--credential`, `--account`, workflow의 `credential`)을 푸는 규칙이다. core와 CLI가 같이 쓴다.
export type AccountCandidate = {
  id: string;
  label: string | null;
  email: string | null;
  // 후보 목록에 보이는 값(이메일·key hint). secret이 아니다.
  hint: string | null;
};

// 계정 지정 값을 하나로 푼다. id가 정확히 맞으면 그것이고, 아니면 id 앞머리·이름·이메일(대소문자 무시) 가운데 맞는 것이
// 하나일 때만이다. 둘 이상이면 고르지 않고 invalid_input(ambiguous)과 후보를 돌려준다.
export function pickAccount<T extends AccountCandidate>(
  rows: readonly T[],
  ref: string,
  noun: string,
): Result<T> {
  const exact = rows.find((row) => row.id === ref);
  if (exact !== undefined) return ok(exact);
  const lower = ref.toLowerCase();
  const matched = rows.filter(
    (row) =>
      row.id.startsWith(ref) ||
      row.label?.toLowerCase() === lower ||
      row.email?.toLowerCase() === lower,
  );
  if (matched.length === 1) return ok(matched[0]!);
  if (matched.length === 0) {
    return err({ code: "not_found", message: `${noun} not found: ${ref}` });
  }
  return err({
    code: "invalid_input",
    message: `${ref} matches more than one ${noun}; use the id`,
    details: {
      reason: "ambiguous",
      candidates: matched.map((row) => ({
        id: row.id,
        label: row.label,
        account: row.hint,
      })),
    },
  });
}

