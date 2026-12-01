import { z } from "zod";

// harness(Claude Code, Codex 같은 CLI)가 자기 대화에 붙인 id다. harness의 resume 명령에 따옴표 없이 들어가고 ledger의
// 사슬(`session_harness_ids`)의 열쇠라서 글자 규칙이 한 곳에 있어야 한다. `ses_`로 시작하는 lophn id가 아니다.
export const HARNESS_SESSION_ID = /^[A-Za-z0-9._:-]{1,200}$/;
export const harnessSessionIdSchema = z.string().regex(HARNESS_SESSION_ID);
