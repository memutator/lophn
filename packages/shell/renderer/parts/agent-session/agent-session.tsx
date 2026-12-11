// agent session 하나가 화면에 보이는 공통 모양: 얼굴(agent 아이콘)과 상태 점. sidebar 줄, 탭, 새 session 목록이
// 이것만 그린다. 점의 규칙은 activity.ts이고, lophn agent와 coding agent(터미널)에서 다른 것은 lophn.ts·coding.ts가 그 값으로 옮긴다.
// 그래서 점 규칙이나 아이콘을 고치면 sidebar와 탭이 같이 바뀐다.
import { Icon } from "@lophn/ui/primitives";

import type { AgentRuntime } from "../../../../protocol/lophn-agent/agent-values.ts";
import { shellIcons } from "../../icons/mod.ts";
import { Avatar, type AvatarLook } from "../avatar/avatar.tsx";
import { HarnessIcon } from "../harnesses/harness-icon.tsx";
import { useHarnesses } from "../harnesses/use-harnesses.tsx";
import { type Vendor, VendorIcon } from "../vendor-icon/vendor-icon.tsx";

export type AgentSessionKind = "lophn" | "coding";

export type AgentFace =
  | { readonly kind: "lophn"; readonly avatar: AvatarLook }
  | {
      readonly kind: "coding";
      readonly vendor: Vendor | undefined;
      /** vendor 아이콘이 없는 harness(plugin)의 아이콘을 그 컴퓨터의 harness 목록에서 찾는 id. */
      readonly harness?: string;
    };

/** 새 session을 열 수 있는 agent 하나: lophn에 정의된 agent(프로필)이거나 즐겨찾기 coding agent CLI다. */
export type AgentChoice =
  | {
      readonly kind: "agent";
      readonly id: string;
      readonly name: string;
      readonly runtime?: AgentRuntime;
      readonly face: AgentFace;
      /** 내장 coding agent에 계정이 둘 이상일 때: 이 줄이 여는 탭이 쓸 계정(`ref`는 계정 id나 사람의 기본 로그인 `default`). */
      readonly account?: {
        readonly harness: "claude-code" | "codex";
        readonly ref: string;
      };
    }
  | {
      readonly kind: "coding";
      readonly id: string;
      readonly name: string;
      readonly face: AgentFace;
      /** 그 harness에 계정이 둘 이상일 때만: 이 줄이 여는 탭이 쓸 계정(`ref`는 계정 id나 사람의 기본 로그인 `default`). */
      readonly account?: {
        readonly harness: "claude-code" | "codex";
        readonly ref: string;
      };
    };

// vendor를 모르는 coding agent는 터미널 아이콘이다. 탭 줄은 글자가 작아 vendor 아이콘도 14px이다.
export function AgentFaceIcon({
  face,
  vendorSize = 16,
}: {
  face: AgentFace;
  vendorSize?: 14 | 16;
}) {
  const list = useHarnesses();
  if (face.kind === "lophn") return <Avatar look={face.avatar} size="sm" />;
  const terminal = <Icon icon={shellIcons.terminal} pixels={14} />;
  if (face.vendor === undefined) {
    return face.harness === undefined ? (
      terminal
    ) : (
      <HarnessIcon
        harness={face.harness}
        list={list}
        size={vendorSize}
        fallback={terminal}
      />
    );
  }
  return <VendorIcon vendor={face.vendor} size={vendorSize} />;
}
