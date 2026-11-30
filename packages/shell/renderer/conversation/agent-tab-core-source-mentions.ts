// core의 `mentions/search` 읽기 한 겹. session이 있으면 그 session으로, 새 대화면 `workspace`로 file을 찾는다.
import {
  type MentionCandidate,
  mentionsSearch,
} from "../../../protocol/acp/mentions.ts";
import type { Env } from "./agent-tab-core-source-env.ts";
import type { SourceResult } from "./agent-tab-source.ts";

export async function searchMentions(
  env: Env,
  session: string | null,
  input: { source: "file" | "cli"; query: string; limit: number },
): Promise<SourceResult<readonly MentionCandidate[]>> {
  if (session === null && input.source !== "file") {
    return { ok: true, value: [] };
  }
  const read = await env.read(
    mentionsSearch,
    session === null
      ? {
          workspace: env.workspace,
          source: "file",
          query: input.query,
          limit: input.limit,
        }
      : {
          session,
          source: input.source,
          query: input.query,
          limit: input.limit,
        },
  );
  return read.ok ? { ok: true, value: read.value.candidates } : read;
}
