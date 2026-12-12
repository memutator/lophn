import { harnessOfRuntime } from "../../../../protocol/coding-agent/harness-adapter.ts";
import type { AvatarLook } from "../../parts/avatar/avatar.tsx";
import type { SidebarAgent } from "../sidebar/sidebar-agent.ts";
import type { AgentListRow } from "./source.ts";
import {
  type AgentRuntime,
  isHarnessRuntime,
} from "../../../../protocol/lophn-agent/agent-values.ts";
import { codingBuiltinOf } from "../../../../protocol/lophn-agent/workspaces.ts";
import {
  harnessVendorOf,
  type Vendor,
} from "../../parts/vendor-icon/vendors.ts";

/**
 * 내장 coding agent와 harness runtime agent의 얼굴은 그 제품의 아이콘이다. lophn agent처럼 꾸미지 않는다.
 * 해당하지 않으면 undefined. 아이콘 그림 대신 이름 표만 읽어 폰의 data 층도 이 파일을 쓴다.
 */
export function codingFaceOf(
  agent: string,
  runtime?: AgentRuntime,
): { readonly kind: "vendor"; readonly vendor: Vendor } | undefined {
  const harness =
    runtime !== undefined && isHarnessRuntime(runtime)
      ? harnessOfRuntime(runtime)
      : codingBuiltinOf(agent)?.harness;
  const vendor = harness === undefined ? undefined : harnessVendorOf(harness);
  return vendor === undefined ? undefined : { kind: "vendor", vendor };
}

export function profileAvatar(
  row: AgentListRow,
  imageSrc: (image: string) => string,
  harness?: string | null,
): AvatarLook {
  if (row.avatar.kind === "image")
    return { kind: "image", src: imageSrc(row.avatar.image) };
  if (row.avatar_custom) return row.avatar;
  return codingFaceOf(row.assignment, harness ?? row.runtime) ?? row.avatar;
}

export function customAvatarOf(profile?: SidebarAgent): AvatarLook | undefined {
  return profile?.customAvatar || profile?.avatar.kind === "image"
    ? profile.avatar
    : undefined;
}

// 같은 agent가 다른 harness로 동시에 일할 수 있어 session마다 고른다.
export function sessionAvatar(
  profile: SidebarAgent | undefined,
  harness: string | null | undefined,
): AvatarLook | undefined {
  if (!harness) return profile?.avatar;
  const custom = customAvatarOf(profile);
  if (custom) return custom;
  return (
    codingFaceOf(profile?.assignment ?? "", harness) ?? {
      kind: "initial",
      text: (profile?.name ?? harness).slice(0, 1),
    }
  );
}
