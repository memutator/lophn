// `lophn harness detect|refresh|install|status|uninstall|sync_skills`의 입력이다. 입구는 `harness.ts`다.
import { z } from "zod";
import {
  harnessIdSchema,
  pluginHarnessIdSchema,
} from "../../protocol/coding-agent/mod.ts";
import { harnessTerminalSchema } from "../../protocol/plugins/declaration.ts";

// 개발 실행의 hook command다. hook command는 shell 문자열이 되므로 공백·따옴표·`..` 없는 절대 경로만 받는다.
// Windows는 드라이브로 시작하고 `/`로 나눈 꼴(`C:/…`)이다. harness가 hook을 Git Bash로 돌려도 cmd로 돌려도 읽힌다.
const hookCommandSchema = z
  .string()
  .regex(/^(?:\/|[A-Za-z]:\/)[\w./-]+$/)
  .refine((path) => !path.includes(".."));

// 켜진 plugin harness의 터미널 칸이다. CLI process는 plugin 폴더를 읽지 않으므로(승인을 다시 짜야 한다) core가 등록의 row를 넘긴다.
// 내장 id는 이 목록에서 찾지 않는다.
const adaptersSchema = z
  .array(
    harnessTerminalSchema.extend({
      id: pluginHarnessIdSchema,
      label: z.string(),
    }),
  )
  .max(64)
  .optional();

export const harnessDetectInputSchema = z.strictObject({
  adapters: adaptersSchema,
});

export const harnessInstallInputSchema = z.strictObject({
  harness: harnessIdSchema,
  adapters: adaptersSchema,
  dry_run: z.boolean().optional(),
  command: hookCommandSchema.optional(),
});

// 모든 harness의 `install --dry_run`을 한 process에서 돈다. Settings가 harness마다 process를 띄우지 않게 한다.
export const harnessStatusInputSchema = z.strictObject({
  command: hookCommandSchema.optional(),
  adapters: adaptersSchema,
});

export const harnessUninstallInputSchema = z.strictObject({
  harness: harnessIdSchema,
  adapters: adaptersSchema,
});
