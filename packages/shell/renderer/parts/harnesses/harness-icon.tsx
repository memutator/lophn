// harness 하나의 아이콘. 내장은 vendor 아이콘이고 plugin은 선언한 `icon_svg`를 `<img>`로만 그린다(SVG 글을 DOM에 펼치지 않는다:
// script가 든 SVG가 `<img>` 안에서는 돌지 않는다). plugin이 아이콘을 안 냈으면 공용 plugin 아이콘이고, 둘 다 아니면 fallback이다.
import { Icon } from "@lophn/ui/primitives";
import type { ReactNode } from "react";

import { settingsIcons } from "../../icons/mod.ts";
import { VendorIcon } from "../vendor-icon/vendor-icon.tsx";
import { harnessVendorOf } from "../vendor-icon/vendors.ts";
import { type HarnessList, lineOf } from "./harnesses.ts";

export function HarnessIcon({
  harness,
  list,
  size = 16,
  fallback = null,
}: {
  harness: string;
  list: HarnessList;
  size?: number;
  fallback?: ReactNode;
}): ReactNode {
  const line = lineOf(list, harness);
  if (line?.icon_svg != null) {
    return (
      <img
        src={line.icon_svg}
        width={size}
        height={size}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
    );
  }
  const vendor = harnessVendorOf(harness);
  if (vendor !== undefined) return <VendorIcon vendor={vendor} size={size} />;
  if (line?.owner.kind === "plugin") {
    return <Icon icon={settingsIcons.extensionPackages} pixels={size} />;
  }
  return fallback;
}
