// theme의 모양(모서리, 반투명 card와 blur, glow, 창 바탕)을 shell 틀에 입힌 장면. light는 Glass, dark는 Neon이다.
// gallery에는 main이 없어 Settings의 가짜 통로처럼 같은 순수 함수로 만든 CSS를 이 문서에 넣는다.
import {
  APPEARANCE_DEFAULTS,
  BUILT_IN_THEMES,
  parseAppearance,
} from "@lophn/ui";
import { paintAppearance } from "../../../../../packages/shell/renderer/desktop/settings/appearance/testdata/paint.ts";
import { ShellScene } from "./shell-scene.tsx";

export function ShapeThemeScene() {
  const appearance = parseAppearance({
    ...APPEARANCE_DEFAULTS,
    light_theme: "glass",
    dark_theme: "neon",
  });
  if (appearance !== undefined) paintAppearance(appearance, BUILT_IN_THEMES);
  return <ShellScene variant="project" owners />;
}
