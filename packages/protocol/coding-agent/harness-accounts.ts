import { z } from "zod";
import { idSchema } from "../base/ids.ts";

// lophn이 띄우는 Claude Code·Codex의 계정이다. 사람의 기본 로그인(System default, `~/.claude`·`~/.codex`)은 늘 있고 id가 없다(null).
// 추가 계정은 lophn data 안의 계정 폴더를 그 CLI의 설정 폴더로 지정해(`CLAUDE_CONFIG_DIR`·`CODEX_HOME`) 띄운다. 로그인과 실행 상태만
// 계정마다 따로이고 skill·설정·MCP·대화 기록은 기본 폴더와 같이 쓴다. secret은 lophn이 갖지 않는다.
export const ACCOUNT_HARNESSES = ["claude-code", "codex"] as const;
export const harnessAccountHarnessSchema = z.enum(ACCOUNT_HARNESSES);
export type HarnessAccountHarness = z.infer<typeof harnessAccountHarnessSchema>;

export const harnessAccountSchema = z.object({
  id: idSchema("hac"),
  harness: harnessAccountHarnessSchema,
  label: z.string().nullable(),
  email: z.string(),
  // Claude는 조직, Codex는 ChatGPT 워크스페이스다.
  organization_id: z.string().nullable(),
  organization_name: z.string().nullable(),
  active: z.boolean(),
  created_at: z.string(),
  revision: z.number().int().positive(),
});
export type HarnessAccount = z.infer<typeof harnessAccountSchema>;
