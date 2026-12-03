// layout 파일의 terminal 탭 값.
// - coding agent 터미널: harness + 최신 cli_session_id + view("gui" | "tui") + cwd(선택 참조 포함).
// - 일반 shell 터미널: cwd(+ 선택 참조). split group 소속이거나 사람이 이름을 붙인(`title`) 경우만 desk schema가 허락한다.
// agent가 연 `host:` 터미널은 저장하지 않는다.
import { z } from "zod";
import { harnessIdSchema } from "../../../../protocol/coding-agent/harness-id.ts";
import { defineTabKind } from "./kind.ts";
import { idOf, tabKey } from "./values.ts";

const nonHostTabKey = tabKey.refine((key) => !key.startsWith("host:"), {
  message: "agent-owned host terminal tabs are not persisted",
});

const terminalRef = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const worktreeId = z.string().refine((value) => idOf("wkt", value) !== null);
const sessionId = z.string().refine((value) => idOf("ses", value) !== null);

const codingTerminalSchema = z.strictObject({
  kind: z.literal("terminal"),
  key: nonHostTabKey,
  harness: harnessIdSchema,
  cli_session_id: z.string().min(1).max(512),
  view: z.enum(["gui", "tui"]),
  cwd: z.string().min(1).max(4096),
  project_folder: z.string().min(1).max(256).optional(),
  worktree_id: worktreeId.optional(),
  title: z.string().min(1).max(400).optional(),
  pinned_title: z.string().min(1).max(400).optional(),
  session_id: sessionId.optional(),
  terminal_ref: terminalRef.optional(),
});

const shellTerminalSchema = z.strictObject({
  kind: z.literal("terminal"),
  key: nonHostTabKey,
  cwd: z.string().min(1).max(4096),
  project_folder: z.string().min(1).max(256).optional(),
  worktree_id: worktreeId.optional(),
  title: z.string().min(1).max(400).optional(),
  terminal_ref: terminalRef.optional(),
});

export const terminalKind = defineTabKind({
  kind: "terminal",
  layout: z.union([codingTerminalSchema, shellTerminalSchema]),
  restore: (tab) => Promise.resolve({ kind: "tab", tab }),
});
