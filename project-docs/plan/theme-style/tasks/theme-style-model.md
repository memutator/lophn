# theme-style-model

- 단위: feat (wave 1)
- 선행: 없음
- 소유(이 task만 고친다):
  - `packages/design/themes.ts`
  - `packages/design/theme-style.ts`
  - `packages/design/appearance.ts`
  - `packages/design/appearance_test.ts`

Implement validated styling model, existing inheritance, per-mode CSS, presets, and font precedence per roadmap, including security regression checks in existing tests. Shape contract: elevation roles card/raised/floating/inset map to arrays of {x,y,blur,spread,color,inset?}, border same roles map to {width,top?,right?,bottom?,left?} hex, fill roles ink/card map to {gradient,angle?}, texture {image? or pattern:"scanlines",opacity,blend,target:"window"|"card"}, text {color,blur}, window {material:"none"|"glass",tint}. Fonts top-level {ui?,code?,reading?} validated via existing font-name rule. Appearance adds font/code_font/reading_font "theme" as defaults with previous default stacks when not set. Existing shape.shadow/glow go away via separate worker migration; share exact conversion. CSS contracts follow in README.
