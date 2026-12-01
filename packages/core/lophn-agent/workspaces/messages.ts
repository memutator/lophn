import { createHash } from "node:crypto";
import { err, ok, type Result } from "../../../base/mod.ts";
import type { Id } from "../../../protocol/base/ids.ts";
import { callFromRef } from "../../../protocol/lophn-agent/calls.ts";
import {
  blocksSummary,
  contentOfBlocks,
  MESSAGE_BODY_FIELD,
  MESSAGE_BODY_OWNER_KIND,
  MESSAGE_CONTENT_PURPOSE,
  serializeMessageContent,
} from "../../../protocol/lophn-agent/mod.ts";
import { TEAM_MEMBER_PREAMBLE } from "../../../protocol/lophn-agent/team.ts";
import type { Tx } from "../../../protocol/server/mod.ts";
import type { RoutedInput } from "../../router/ports.ts";
import { registerImageRefs } from "../session/message-images.ts";
import { loadSession, nextMessageSeq } from "../session/model.ts";
import { createCheckpoint } from "../session/rewind/mod.ts";
import { autoSessionTitle } from "../session/session-title.ts";

// call, reply, reaction, notice를 받는 session 기록(messages 행)에 쓴다. lophn InputTransport가 배달하는
// tx에서 부른다. 사람 메시지는 보내는 쪽이 먼저 쓰므로 `message`가 있으면 그 id를 돌려줄 뿐이다.
// 본문 blob과 image block의 blob은 호출한 자격의 이름으로 준비돼 있어야 한다.
export function createReceivedRecorder(deps: { principal(): string }) {
  return {
    record(tx: Tx, session: Id<"ses">, input: RoutedInput): Result<Id<"msg">> {
      if (input.message !== null) return ok(input.message);
      const row = loadSession(tx, session);
      if (row === undefined) {
        return err({ code: "not_found", message: "session not found" });
      }
      if (row.lifecycle !== "open") {
        return err({ code: "conflict", message: "the session is archived" });
      }
      const bytes = serializeMessageContent(contentOfBlocks(input.body));
      const hash = createHash("sha256").update(bytes).digest("hex");
      const id = tx.newId("msg") as Id<"msg">;
      const seq = nextMessageSeq(tx);
      const from = input.from;
      tx.sql.run(
        `insert into messages (id, session, from_kind, from_ref, call,
           reply_to, refs, reply, event, fail_reason, delivery, workflow_instance, workflow_task, turn, body,
           created_seq, created_at, state_seq)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, null, ?, ?, ?, ?)`,
        [
          id,
          session,
          from.kind,
          callFromRef(from),
          input.call,
          input.reply_to,
          JSON.stringify(input.refs),
          input.kind === "call" ? input.reply : null,
          input.kind === "reaction" ? input.event : null,
          input.outcome?.reason ?? null,
          from.kind === "human" ? input.delivery : "next_turn",
          input.workflow?.instance ?? null,
          input.workflow?.task ?? null,
          hash,
          seq,
          tx.now(),
          seq,
        ],
      );
      const registered = tx.registerBlobRef({
        owner_kind: MESSAGE_BODY_OWNER_KIND,
        owner_key: id,
        field: MESSAGE_BODY_FIELD,
        registered_seq: String(seq),
        source: {
          kind: "prepared",
          blob: {
            preparation: hash,
            principal: deps.principal(),
            purpose: MESSAGE_CONTENT_PURPOSE,
            hash,
            size_bytes: bytes.length,
          },
        },
      });
      if (!registered.ok) return registered;
      const images = registerImageRefs(
        tx,
        id,
        String(seq),
        deps.principal(),
        input.body,
      );
      if (!images.ok) return images;
      // call로 시작한 session은 사람의 첫 말이 없어 자동 제목이 붙지 않았고, 탭과 sidebar에 agent 이름으로만 보였다.
      // 제목이 없는 session이 받는 call의 맡긴 글로 제목을 정한다(사람의 첫 말과 같은 규칙). `spawn`이 앞에 붙인 고정 글은
      // 빼고 연 session이 쓴 글로 정한다(안 그러면 모든 팀원의 제목이 그 고정 글이다).
      // workflow call은 제외한다: 그 session의 제목은 workflow가 따로 정한다.
      if (
        input.kind === "call" &&
        input.workflow == null &&
        row.title === null
      ) {
        const title = autoSessionTitle(
          blocksSummary(
            input.body.filter(
              (block) =>
                !(block.type === "text" && block.text === TEAM_MEMBER_PREAMBLE),
            ),
          ),
        );
        if (title !== null) {
          tx.sql.run("update sessions set title = ? where id = ?", [
            title,
            session,
          ]);
        }
      }
      // turn을 시작하는 call(workflow call 포함)과 답도 rewind로 돌아갈 시점이다.
      if (input.kind === "call" || input.kind === "reply") {
        const checkpoint = createCheckpoint(tx, {
          id,
          session,
          from_kind: from.kind,
          delivery: null,
          copied_from: null,
        });
        if (!checkpoint.ok) return checkpoint;
      }
      return ok(id);
    },
  };
}
