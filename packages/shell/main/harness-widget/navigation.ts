// widget view의 navigation 규칙. Electron 없는 순수 함수다. 자기 host의 file로만 갈 수 있고, 사용자가 누른 http/https link는
// artifact view와 같은 판단(`artifact/navigation.ts`)으로 renderer에 넘겨 browser 탭으로 연다.
import {
  type ArtifactNavigation,
  decideArtifactNavigation,
} from "../artifact/navigation.ts";
import { WIDGET_SCHEME } from "./serve.ts";

export function decideWidgetNavigation(input: {
  url: string;
  isMainFrame: boolean;
  host: string;
}): ArtifactNavigation {
  try {
    const url = new URL(input.url);
    if (url.protocol === `${WIDGET_SCHEME}:` && url.hostname === input.host) {
      return { allow: true };
    }
  } catch {
    return { allow: false };
  }
  // artifact scheme 쪽의 "자기 host" 판정은 이 view에 속하지 않으므로 허용을 거절로 바꾼다.
  const decision = decideArtifactNavigation(input);
  return decision.allow ? { allow: false } : decision;
}
