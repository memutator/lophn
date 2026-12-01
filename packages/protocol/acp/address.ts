import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { terminalRefSchema } from "../coding-agent/terminals.ts";

// ACP가 대화를 부르는 주소 둘이다. `session`은 기록(`ses_`)이라 lophn 대화와 background run을 부르고, `terminal`은 터미널 탭(`trm_`)이라
// 그 탭의 GUI 화면(handle)을 부른다. 같은 대화가 탭에 묶여 있어도 화면은 탭을 부른다(탭이 바뀌어도 화면 주소가 같고, 기록 없는 탭도
// 부를 수 있다). 기록 하나로 대화를 가리킬 때는 `session`이다.
export const acpAddressShapes = {
  session: { session: idSchema("ses") },
  terminal: { terminal: terminalRefSchema },
} as const;

/** 주소 칸을 더한 입력 둘(`session`이나 `terminal`) 가운데 하나. */
export const acpAddressed = <S extends z.ZodRawShape>(shape: S) =>
  z.union([
    z.strictObject({ ...acpAddressShapes.session, ...shape }),
    z.strictObject({ ...acpAddressShapes.terminal, ...shape }),
  ]);

export type AcpAddress =
  | { session: z.infer<typeof acpAddressShapes.session.session> }
  | { terminal: string };
