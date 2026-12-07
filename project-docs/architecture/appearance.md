# appearance

사람이 고른 모드(light, dark, system), 모드별 theme(색과 모양), accent 색, 글꼴, 글자 크기, 밀도가 lophn의 모든 문서에 같이 닿게 하는 메커니즘이다. 문서는 desktop 창, overlay, 보호 입력 창, 사용자 앱 화면과 artifact 화면이다. 앱 화면과 artifact 화면은 shell 창의 `<webview>` guest다. 사람은 Settings › Appearance에서 theme, accent 색, preset, 설치된 글꼴을 고르고, 고른 값은 열린 문서와 이후 열리는 문서에 같은 모양으로 적용된다. token과 component의 자리는 `ui-kit.md`다.

## 문제

lophn은 사람이 오래 읽고 쓰는 앱이라 색과 글꼴을 자기 취향대로 바꾸고 싶어 한다. 문제는 화면이 한 문서가 아니라는 점이다. desktop 창, 따로 뜨는 overlay와 보호 입력 창, CSP가 걸린 사용자 앱 guest, token 정의가 아예 없는 artifact 문서가 모두 같은 변수를 쓴다. 문서마다 다른 길로 값을 받으면 한쪽만 바뀌고, 사용자 앱이나 AI가 만든 앱이 받는 CSS가 injection 경로가 된다. 사람이 고른 모양이 어느 문서에서는 적용되지 않거나, 값 하나로 앱 화면이 깨지거나, 앱마다 따로 놀면 이 메커니즘은 실패다.

## 목표와 비목표

- 목표: 사람이 고른 appearance가 shell 화면, overlay, 보호 입력 창, 앱 화면, artifact 화면에 같은 token 변수로 닿는다. token 변수만 쓴 앱은 따로 고치지 않아도 따라 바뀐다. 색 역할이 화면마다 같다. 대비를 지킨다.
- 목표: 사람과 agent가 theme file 하나로 색과 모양을 더하고, 저장하면 바로 화면이 바뀐다. 다른 theme을 고르면 그 theme의 색·모양·글꼴이 적용된다. 지원하는 desktop 환경에서 창 재질까지 적용한다.
- 비목표: 사용자가 CSS를 넣는 길. 간격·크기 token과 layout을 바꾸기. plugin이 shell 창에 CSS를 넣는 길. VS Code theme 바로 가져오기. 앱이 자기 theme을 내는 것. hex 색이나 글꼴 이름을 직접 쓴 앱 CSS를 검사하거나 고치는 일. 이미 만든 xterm 터미널의 글꼴 즉시 갱신.

## 모델

고르는 값은 열다섯 개다. 모두 core의 선언 설정(`shell.*`)에 저장되고 기본 값이 있다. 열다섯 값은 하나의 묶음(Appearance)으로 다룬다. 문서 읽기 폭(`shell.reading_width`)은 이 묶음에 들지 않는다. 읽기 폭은 문서가 따로 읽는다. Linux의 투명 창 opt-in인 `shell.linux_glass`는 main이 창을 만들 때 읽는다.

흐름은 설정 → main → 모든 lophn 문서의 CSS다. main은 core 설정의 사본을 두고 설정이 바뀔 때마다 다시 읽는다(`settings.md`). 그래서 Settings 화면이 바꾸든 `lophn settings set`이나 agent가 바꾸든 같은 길로 적용된다.

```
Settings › Appearance, lophn settings set, agent
  고르면 선언 설정 shell.*에 저장 (core가 값을 검사한다)
        │ settings 변경
        ▼
main (core 설정의 사본: shell.* 값과 shell.themes 항목)
  1. 값을 다시 검사한다 (목록 밖 값이면 지금 모양을 둔다)
  2. nativeTheme.themeSource = mode
  3. 모드별 theme에 accent와 글꼴 설정을 적용한 뒤 기본이 아닌 appearance를 CSS 변수로 만든다
     (desktop 창 재질은 활성 모드와 OS 지원을 보고 main이 설정한다)
     (바탕·texture 그림 주소를 넣는 shell CSS와 다른 문서용 CSS)
  4. lophn 문서(lophn-shell://, lophn-app://, lophn-artifact://. <webview> guest 포함)의
     webContents마다 insertCSS한다. 그림이 든 CSS는 lophn-shell:// 문서에만 넣는다
       - 값이 바뀌면 옛 CSS를 지우고 새 CSS를 넣는다
       - 문서를 새로 읽을 때마다(dom-ready) 지금 CSS를 다시 넣는다
       - artifact 문서에는 token 정의가 없어 token 정의 전체와 scroll 막대 규칙을 appearance CSS 앞에 붙인다
```

- 값을 main에 보내는 통로는 없다. desktop 창이 직접 쓰는 것은 자기 문서의 `data-theme`(모드)뿐이고, 같은 설정 event로 맞춘다. 나머지는 desktop 창도 앱 화면 guest와 같은 길(main의 insertCSS)로 받는다.
- 첫 창을 열기 전(core가 아직 붙기 전, "lophn is getting ready." 화면)에는 main이 `<data root>/settings.json`과 `<data root>/themes/`를 같은 검사 규칙으로 한 번 읽어 `nativeTheme.themeSource`, 창 `backgroundColor`, 초기 CSS를 미리 맞춘다. core가 붙어 설정 사본을 읽으면 그때부터는 core 설정 사본이 정본으로 이어받는다.
- CSS는 insertCSS로 들어가 앱 화면 guest의 CSP를 지난다. 그래서 CSS 문자열에 들어가는 값은 preset 상수, 허용 목록의 굵기, 검사한 Custom 글꼴 이름, hex 색, theme 모양의 범위 안 수, 창 바탕 그림 주소뿐이다(지키는 것 3).
- 덮어쓰는 CSS를 만드는 규칙은 순수 함수 하나이고 main, gallery, test가 같은 규칙을 쓴다. core도 설정을 받을 때 같은 규칙으로 theme과 글꼴 이름을 본다.
- theme JSON을 바꾸면 설정 event로 CSS와 목록을 갱신한다. 그림 file만 바꾸면 main이 CSS를 다시 만들고 주소의 revision이 바뀌어 옛 cache를 쓰지 않는다.

### theme

theme 하나는 한 모드(light 또는 dark)의 palette와 표면별 모양을 정한다. 덮는 것은 hex 값을 가진 색 token 모두다: `color.*`(surface, border, text, ink, link, focus, selection, danger), `status.*`, `chart.*`, `diff.*`, `code.*`(syntax), `terminal.*`(ANSI 16), `tabStrip.*`, `floating.surface·hover`. file icon 색(식별 색), 창 닫기 단추(OS 모양), 그림자와 backdrop(hex가 아니다)은 덮지 않는다.

- 사람은 light용 theme과 dark용 theme을 따로 고른다. 모드는 둘 중 무엇을 쓸지 정한다. dark 판만 있는 theme도 그대로 들어온다.
- 내장 theme: Warm(기본), Neutral, Cool은 light·dark 판이 하나씩 있고, Tokyo Night(dark)와 Tokyo Night Day(light)가 있다. Neon(dark)은 각진 모서리와 cyan glow, Neumorph(light)는 두 방향의 그림자, Brutal(light)은 두꺼운 테두리와 단단한 그림자, CRT(dark)는 scanline과 text glow를 쓴다. 새 preset ID는 `preset:neumorph`, `preset:brutal`, `preset:crt`다. 선택과 `extends`에 쓰며 사용자 file의 ID와 이름이 겹칠 수 없다.
- theme file: `<data root>/themes/<id>.json`. core의 설정 묶음 `shell.themes`의 항목이다(`settings.md`). core가 folder를 만들고 읽고 지켜보며, 사람이 file을 두거나 `lophn settings set shell.themes.<id>`로 쓴다. id는 file 이름이고 소문자·숫자·`-`(1~64자)다. 모양은 `{ "name"?, "mode"?: "light"|"dark", "extends"?: <theme id>, "colors"?: { "<token 경로>": "<hex>" }, "surfaces"?: { … }, "states"?: { … }, "shape"?: { … }, "window"?: { … }, "fonts"?: { "ui"?, "code"?, "reading"? } }`이고 경로는 `color.surface.base`, `code.token.keyword`, `chart.series.0`처럼 token 정의의 점 경로다. 빠진 색·글꼴·모양 값은 `extends`의 theme(내장이나 다른 file)에서, 없으면 같은 모드의 기본 theme에서 채운다. mode는 `extends`가 있으면 그 theme을 따른다.
- 쓸 수 없는 file(이름 규칙 위반, 257 KiB 초과, JSON 아님, 모양 틀림, mode도 extends도 없음, 없는 extends, extends 고리, 내장 id와 같은 이름)은 목록에 오르지 않고 Settings의 Themes folder 줄 아래에 이유와 함께 보인다. 명령으로 쓰는 theme이 이 가운데 하나면 core가 이유와 함께 거절한다.
- 모르는 경로와 hex가 아닌 값은 그 색만 버리고 상속 값을 쓴다. 모양의 모르는 칸과 범위 밖 값도 그 칸만 버린다. 대비가 모자란 짝(지키는 것 8)도 막지 않는다. 셋 다 그 theme을 고른 줄 아래에 문제로 보이고, 명령으로 쓴 쪽에는 답의 notes로 돌아간다.
- 고른 id가 목록에 없거나(file을 지웠다) 모드가 다르면 그 모드의 기본 theme을 쓰고, Settings는 그 id에 not found를 붙여 보인다. 설정을 바꿀 때는 core가 없는 id와 모드가 다른 id를 거절한다.

### 표면 역할

`surfaces.<role>`은 색과 효과를 정한다. 빠진 속성은 같은 role의 상속 값, palette에서 파생한 기본값 순으로 채운다.

| Role | 쓰는 표면 | 기본 색 |
|---|---|---|
| `window` | 창 바탕과 wallpaper | `color.surface.shell` |
| `chrome` | sidebar, title bar, 탭 줄 | 투명, window가 비침 |
| `card` | content host, 앱·artifact host, 활성 탭 | `color.surface.base` |
| `card-header` | scroll 칸 밖의 머리와 card 안 bar | 비어 있다. card가 비친다 |
| `inset` | code, tool 출력, 안쪽 block | `color.surface.subtle` |
| `field` | 입력칸, select trigger | `color.surface.base` |
| `raised` | secondary 버튼 | `color.surface.base` |
| `chip` | badge, tag, kbd | `color.surface.muted` |
| `segment` | segmented control track과 thumb | `color.surface.muted`, `color.surface.base` |
| `floating` | menu, popover, palette, tooltip, toast, 반투명 card theme에서의 float와 tray popup | `floating.surface` |
| `panel` | Status·permissions panel, dialog | `floating.surface` |

role마다 `color`(hex), `opacity`(0.4~1), `blur`(0~40 px), `fill`(hex gradient 2~4색과 angle), `texture`(그림 또는 scanlines, opacity, blend), `border`(0~4 px 안쪽, 변별 hex), `elevation`(최대 6개 shadow)을 받는다. shadow의 x·y·spread는 -32~32 px이고 blur는 0~48 px다. `field`, `floating`, `panel`은 hex의 alpha를 반영한 최종 채우기에 각각 0.85, 0.85, 0.95의 opacity 하한을 적용한다. `card-header`는 기본으로 아무것도 칠하지 않아 card가 그대로 비친다. Header에 명시한 색·opacity·fill·texture·blur는 그 header의 바탕으로 쓴다. floating과 panel은 card와 독립적으로 적용된다. 반투명 card theme의 작업대 float(고정 float 포함)와 tray popup은 `floating`을 쓴다. 이 theme에서 floating blur를 생략하면 16px를 쓴다. 불투명 card theme의 float와 tray popup은 기존 card 표면을 쓴다.

`states`의 `hover`, `pressed`, `selected`, `disabled`는 현재 글자색을 아래 표면에 얹는 layer의 세기(0~1)다. 기본 세기는 각각 0.07, 0.13, 0.10, 0.05다. primary·danger 등 의미를 가진 action 색은 palette에서 고른다.

`shape`는 모서리 배율 `radius`(0~1.5), primary button의 `ink` gradient, 글자의 `text` glow, 창의 `wallpaper`를 정한다. OS 창 재질과 tint는 최상위 `window`에 둔다.

- texture와 wallpaper 그림은 `<data root>/themes/` 바로 아래의 png, jpg, webp, gif(8 MiB 이하)다. shell protocol은 유효한 일반 file을 내주고, symlink나 쓸 수 없는 그림은 404로 답한다. 이미지 주소의 revision은 ctime을 ns로 읽은 값과 byte 크기다. 이 주소는 shell 문서에서만 쓴다.
- core 시작 때 data step이 옛 `shape`의 표면 설정을 role로 옮긴다. 먼저 옛 shadow와 glow에서 elevation을 만드는 step을 적용한다. 기존 file에 새 role 속성이 있으면 그 값을 유지한다. 전역 opacity와 blur는 card·floating·panel에, dialog elevation은 panel에 옮긴다. 옮긴 뒤 floating·panel에는 역할별 opacity 하한이 적용된다.
- 새 theme은 gallery의 Theme surface matrix에서 대표 화면과 함께 확인한다. 사용자 theme JSON과 custom parent를 함께 열어 주요 화면을 찍는다.

### 창 재질

활성 모드의 theme이 `window.material: "glass"`이면 macOS에서는 vibrancy, Windows 11 22H2 이상에서는 acrylic을 쓴다. main은 theme이나 OS 모드가 바뀌면 열린 창의 재질과 tint를 갱신한다. 지원되지 않는 환경에서는 같은 theme의 wallpaper와 shell 배경을 그린다. OS 접근성 설정으로 투명도를 줄이거나 고대비를 쓰는 경우에도 fallback을 쓴다.

Linux에서 `shell.linux_glass`를 켜면 재시작 후 투명 창을 사용할 수 있다. blur 없이 비쳐도 뒤 화면이 강하게 드러나지 않도록 shell tint는 기본적으로 최소 0.88로 둔다. Settings는 현재 재질과 opt-in 변경 뒤 재시작이 필요한지를 표시한다.

KWin이 X11 화면에서 Blur 효과를 알리면 lophn은 자기 desktop 창에 창 전체 blur를 요청한다. X11 로그인 세션과 Electron을 X11 모드로 띄운 KWin XWayland에 같은 규칙을 쓴다. 창을 열거나 재질이 Glass로 바뀔 때 요청하고 Glass를 쓰지 않게 되면 요청을 지운다. 요청이 성공한 창만 theme의 tint를 그대로 쓴다. 효과나 Xorg의 `xprop`을 쓸 수 없거나 요청에 실패하면 기존 0.88 하한을 유지한다. native Wayland의 blur는 compositor 규칙을 따른다.

### accent

`shell.accent`는 `theme`(고른 theme에 적힌 ink·focus·selection을 쓴다, 기본)이거나 `#rrggbb` 하나다. hex이면 그 색에서 모드마다 ink background·text·hover·soft, focus, selection을 만들어 theme 위에 덮는다. 색상(hue)과 채도는 두고 OKLCH 명도만 옮겨 대비를 맞춘다.

- ink background는 카드 바탕(`surface.base`)과 3:1이 될 때까지 바탕에서 멀어진다. ink 글자는 theme의 바탕색과 글자색 중 대비가 큰 쪽이고, 4.5:1이 안 되면 바탕에서 더 멀어지며 바탕 쪽 글자를 쓴다. hover는 글자에서 한 걸음 더 멀어진다.
- focus는 모든 바탕과 3:1이 될 때까지 바탕에서 멀어진다. selection·soft는 카드 바탕에 accent를 섞되 primary 글자와 4.5:1이 남는 만큼만 섞는다.
- Settings는 theme을 따르기, 옛 accent preset의 네 색(Blue, Green, Purple, Orange), 그리고 아무 색을 고르는 색 칸(OS 색 고르기 창)을 보인다. 그래서 보이는 색은 고른 색과 명도가 조금 다를 수 있다.

### 값과 preset

preset은 token과 같은 경로 모양이라 CSS 변수 이름이 token과 같다. 기본 preset은 아무것도 덮지 않는다. 기본이 아닌 선택만 덮고, 모두 기본이면 CSS는 빈 문자열이다.

| 설정 key | 값(기본 먼저) | 바뀌는 token |
|---|---|---|
| `shell.mode` | system, light, dark | CSS가 아니라 `data-theme`과 `nativeTheme.themeSource` |
| `shell.light_theme`, `shell.dark_theme` | theme id(기본 `warm-light`, `warm-dark`) | 그 모드의 색 token 전부(위 "theme") |
| `shell.accent` | theme, `#rrggbb` | `color.ink`(background·text·hover·soft), `color.focus`, `color.selection` |
| `shell.font`, `shell.font_custom`, `shell.font_weight` | theme, pretendard, system, custom / 100~900(400) | `font.sans`, `font.weight.regular`(UI 본문 굵기. medium·semibold는 그대로라 강조·제목은 따로 굵다) |
| `shell.code_font`, `shell.code_font_custom`, `shell.code_font_weight` | theme, jetbrains-mono, system, custom / 100~900(400) | `font.mono`, `font.weight.mono`(`code`·`pre`·`.mono`, 코드 편집기, xterm) |
| `shell.reading_font`, `shell.reading_font_custom`, `shell.reading_font_weight` | theme, ui, serif, custom / 100~900(400) | `font.reading`(문서·대화 본문: design `Markdown`, markdown 편집기), `font.weight.reading`. ui는 `font.sans`와 그 굵기를 따른다. serif는 글꼴을 싣지 않고 OS serif stack이다 |
| `shell.text_size` | default, small, large | `type.*.size·line`(비율 0.92, 1.12) |
| `shell.density` | comfortable, compact, touch | `control`, `field.gap`, `menu.row`, `tree.row`, `palette.item`, `layout.panePadding`, `tab.contentGap`. touch는 `type.body`(16px)도 덮는다 |
| `shell.reading_width` | narrow, default, wide | CSS가 아니다. 문서가 따로 읽는다 |

- `touch`는 폰 remote 화면의 밀도다: control 높이 44px 이상(sm 44, md 48, lg 52), menu·tree 행 44px, palette 항목 48px, 본문 16px(그보다 작으면 폰 browser가 입력 칸 focus 때 화면을 키운다). remote 화면이 늘 이 값으로 그린다. Settings의 밀도 고르기에는 없고 설정 schema는 `DENSITIES`를 읽어 받기는 한다.
- `color.surface.shell`은 창 바탕(sidebar·title bar 뒤)이고 content card는 `surface.base`다.
- 모서리 `radius`는 xs 6, sm 8, md 10, lg 14, xl 20, full 9999px이다. preset으로는 바뀌지 않고 theme의 `shape.radius`가 xs~xl에 배율을 곱한다. Dialog·Sheet·Palette는 xl, 떠 있는 표면(FloatPanel·Menu·Popover·Toast)은 lg, Tooltip·입력·Button은 md, SegmentedControl은 full이다.
- accent를 따르는 것: 고른 tab의 강조선(`TabStrip`의 focus 칸, design `Tabs`의 밑줄), primary Button·Switch·badge, focus ring, 고른 행의 selection 바탕.
- 웹 `IconButton`과 `IconToggle`은 `label`을 접근성 이름으로 쓰고 hover·focus에 공통 Tooltip으로 보여 준다. 단축키나 비활성 사유처럼 추가 설명을 주는 Tooltip이 버튼을 trigger로 받으면 그 설명을 우선한다.
- `theme`은 모드별 theme의 `fonts`를 따른다. 빠진 UI·코드 글꼴은 번들 기본값, 빠진 읽기 글꼴은 UI 글꼴을 쓴다. 저장한 명시적 선택이 theme보다 우선한다.
- 글꼴 stack: custom은 `"<이름>", "Pretendard Variable", system-ui, sans-serif`처럼 기본 stack으로 이어진다. 이름의 글꼴이 설치돼 있지 않아도 깨지지 않는다. reading의 custom은 `font.reading`의 기본 stack으로 이어진다.
- 글꼴 고르기: 화면은 이름을 직접 받지 않는다. 글꼴 줄은 design `SearchSelect`(목록 위 검색 칸)에 preset과 설치된 글꼴을 두고, 설치된 글꼴을 고르면 `*_custom`에 family 이름을 쓰고 줄 값을 `custom`으로 한다. 옆 Select가 그 글꼴에 있는 굵기를 고르고, 글꼴을 바꿔 지금 굵기가 없으면 가장 가까운 굵기로 옮긴다. 앱에 실은 Pretendard·JetBrains Mono는 400~600, OS stack(system, serif)과 목록에 없는 이름은 400·700으로 고정한 목록이다.
- 설치된 글꼴: renderer가 Chromium Local Font Access(`queryLocalFonts`)로 OS 글꼴을 읽어 family와 굵기(style 이름과 PostScript 이름 끝에서, 기울임은 뺀다)로 묶는다. desktop 창은 기본 session이라 권한 handler 없이 허용된다. 화면을 열 때 읽고, 비어 있으면 글꼴 칸을 열 때(사람이 누른 때) 다시 읽는다. 앱에 실은 글꼴은 "(built in)"을 붙여 OS에 깐 같은 이름 글꼴과 구별한다. Custom 글꼴 이름 규칙을 어기는 family는 목록에서 뺀다. 저장된 이름이 목록에 없으면 그 이름에 Not installed를 붙여 preset 다음에 두고, 줄 아래에 기본 글꼴을 쓴다고 알린다.

### CSS 모양

덮어쓰는 CSS는 token 정의 CSS와 같은 구조를 따른다.

```
html:root { light 값과 공통 preset }
html[data-theme="dark"] { dark 값 }
@media (prefers-color-scheme: dark) { html:root:not([data-theme="light"]) { dark 값 } }
```

- 선택자에 `html`을 붙여 token 정의의 같은 규칙보다 우선순위가 한 칸 높다. 문서 안 stylesheet의 순서와 상관없이 이긴다.
- desktop 창은 `data-theme`으로, overlay·보호 입력 창·앱 화면·artifact 화면 guest는 `data-theme`이 없어 `prefers-color-scheme`으로 theme을 따른다. main이 `nativeTheme.themeSource`를 맞춰 그 문서들이 desktop 창과 같은 theme이 된다.
- 활성 탭의 바탕과 양쪽 아래 곡선은 한 표면으로 그린다. 반투명 tint, gradient, blur가 곡선에서 끊기지 않는다.
- content card, float, detached·앱 창은 host가 바탕을 한 번 칠한다. 안에 서는 대화·터미널은 그 표면을 비춘다. 반투명 card theme의 float는 선택된 탭과 곡선까지 floating 표면을 이어 그린다. 탭 줄은 window 색 위에 chrome을 칠하고, 선택된 탭과 곡선 자리에서는 floating이 그대로 비친다. Detached 창은 창 재질과 compositor blur를 따른다. 대화 칸을 덮는 층(권한·자식 대화)은 덮인 대화를 숨긴다(`visibility: hidden`과 `inert`, unmount하지 않는다).
- 대화 위의 panel은 `panel`, 입력칸은 `field`, 머리는 `card-header`를 쓴다. 고정 머리(편집 화면 머리, 찾기 줄, 표 머리, 비교 머리)는 scroll 칸 밖에 서고 본문만 scroll한다. 머리 아래로 내용이 지나가지 않는다.
- xterm의 기본 배경, 패딩과 하단 상태 줄은 host 바탕이 비친다. 활성 탭은 공통 card 표면을 쓴다. xterm의 기본 배경은 대비 계산·반전 글자·OSC 색 조회에 쓰는 host 표면 색의 RGB를 유지한다. 반투명 표면에서 프로그램이 SGR로 칠한 일반 cell은 host paint의 RGB만 바꾼다. 같은 표면에서 바탕이 비치는 비율은 cell 색과 무관하다. glyph, 반전, 선택 영역, 커서는 xterm이 그린다. 일반·alternate buffer에 같은 규칙을 쓰며, alternate buffer에서는 명시적인 배경색과 반전 cell 색을 패딩까지 잇는다. 불투명 표면에서는 기존 xterm paint를 사용한다.
- xterm은 색을 option으로 받는다. 숨은 요소에서 바탕·글자·선택·ANSI 16색의 변화를 감지해 이미 열린 터미널의 palette를 갱신한다. 숨은 탭은 다시 보일 때 값을 읽는다. 글꼴과 굵기는 새 터미널부터 바뀐다.

### 사용자 앱에 닿는 길

앱은 `@lophn/ui/tokens.css`의 같은 변수를 쓰므로 main의 insertCSS가 앱 화면 guest에도 같은 변수를 덮는다. 화면 바탕은 host(tab의 card, tray popup, panel)가 칠한다. main은 앱 guest에 `--surface-app-canvas: transparent`를 넣고, `@lophn/ui`의 `base.css`(`body`)와 `AppShell`은 그 값이 있으면 바탕을 칠하지 않는다. 그래서 바탕을 따로 칠하지 않은 앱은 theme이 바뀌어도 host card의 색, gradient, 질감, blur를 그대로 비춘다. lophn 밖에서 연 앱은 window 바탕을 칠한다. artifact 문서도 host 카드의 바탕을 사용할 수 있다. 앱이 직접 그린 불투명 표면은 그 CSS를 따른다.

같은 dom-ready에서 main은 앱 화면 guest(`lophn-app://`) 문서의 `<html>`에 `data-lophn-locale`(lophn 화면의 언어)을 `executeJavaScript`로 적는다. CSP가 페이지 script를 막아도 main이 넣는 script는 돈다. 값은 상수라 페이지 입력이 섞이지 않는다. `@lophn/app-ui`가 이 속성을 보고 자기 문구의 언어를 고르고, 값이 바뀌면 다시 그린다.

## 지키는 것

1. 모든 lophn 문서(desktop 창, overlay, 보호 입력 창, 앱 화면, artifact 화면)가 같은 appearance를 받는다. 값이 바뀌면 지금 열린 문서가 바뀌고, 이후 열리는 문서와 새로 읽은 문서(dom-ready)에도 지금 CSS가 들어간다. lophn 것이 아닌 문서(devtools 등)에는 넣지 않는다.
2. main은 core 설정의 사본에서만 값을 읽고, CSS를 만들기 전에 다시 검사한다. 고르는 값이 목록 밖이면 아무것도 바꾸지 않고 지금 모양을 둔다. 값을 받는 IPC는 없다.
3. CSS 문자열에 들어가는 값은 preset 상수, 허용 목록의 굵기, 검사한 Custom 글꼴 이름, hex 형식(`#rgb`, `#rrggbb`, `#rrggbbaa`)의 색, theme 모양의 범위 안 유한한 수, 창 바탕 그림 주소(`lophn-shell://desktop/themes/<percent-encoding한 이름>?v=<수>-<수>`)뿐이다. 모양 값도 읽을 때와 CSS를 쓰는 자리에서 두 번 검사한다. 그림 file 이름은 경로 구분자가 없는 이름만 받아 themes 폴더 밖을 읽지 않는다. theme file의 색은 읽을 때 검사하고 CSS를 쓰는 자리에서 다시 검사한다. accent는 `#rrggbb`만 받는다. theme id는 소문자·숫자·`-`라 CSS에 들어가지 않고 목록을 찾는 데만 쓴다. Custom 글꼴 이름은 글자·숫자(Unicode, 한글 포함)·공백·`-`·`_`로 1~64자만 받는다. 따옴표, 괄호, 세미콜론, 중괄호, 역슬래시, 줄바꿈이 들어올 수 없어 CSS 문자열 밖으로 나갈 수 없다. core는 설정을 받을 때 이 규칙으로 거절하고, main은 어긴 이름만 버려 기본 글꼴로 둔다(손으로 고친 file의 값). 이것이 앱 화면 guest에 들어가는 CSS의 injection을 막는 경계다.
4. 기본이 아닌 선택만 token을 덮어쓴다. 모두 기본이면 덮어쓰는 CSS는 비어 있다. 단 artifact 문서에는 token 정의가 없으므로 CSS가 비어도 token 정의를 넣는다. scroll 막대도 OS 기본이 아니라 lophn 모양이어야 해서 `design/base.css`의 막대 규칙 사본을 같이 넣는다(body 배경·글꼴 file은 넣지 않는다. page의 것과 부딪친다).
5. 덮어쓰는 CSS는 문서 안 stylesheet의 순서와 상관없이 token 정의를 이긴다.
6. 색 역할이 같다. "주 행동·고른 것·켜진 것·지금 것"의 표시(primary 단추, 강조선, marker, 고른 option 바탕)는 `color.ink.background`다. `color.focus`는 키보드 focus ring, 글 넣는 칸의 focus 테두리, 끌기와 drop 신호(탭 줄 resizer, 칸 divider, drop 자리)에만 쓴다. `color.text.*`는 글자에만 쓰고 표시 색으로 쓰지 않는다. 기본 Ink는 focus·selection·`ink.soft`까지 무채색이라 화면에 accent 색이 하나뿐이다.
7. 되돌릴 수 없는 일을 실제로 하는 단추(지우기 확인, Rewind, 연결 끊기, 값 지우기, Workflow Stop)만 `color.danger`(채운 빨강, 흰 글자)다. accent에 묶지 않는다. Deny·Skip은 secondary다. link(`color.link`)는 accent에 묶지 않는다. link는 "누르는 것"을 알리는 뜻이라 accent가 Ink(검정)일 때도 파랑으로 남는다.
8. 내장 theme과 accent 색으로 만든 색은 대비를 지킨다. 바탕은 surface 다섯과 탭 줄·떠 있는 표면이다. primary·secondary·muted 글자와 모든 바탕 4.5:1, focus와 모든 바탕 3:1, selection·ink.soft 위 primary 글자 4.5:1, ink·danger 단추 글자와 바탕(hover 포함) 4.5:1, code 글자·token과 code block 바탕(subtle)·카드 바탕 4.5:1, status 글자와 카드 바탕 4.5:1, link와 카드 바탕 4.5:1(WCAG 상대 휘도). theme file은 사람이 적은 값을 그대로 쓰고, 모자란 짝을 Settings에 문제로 보인다.
9. 굵기는 그 글꼴의 본문 굵기만 바꾼다. 강조·제목 굵기(medium, semibold)는 그대로 더 굵다.
10. 사람이 고르는 것은 preset, 설치된 글꼴 이름, theme(내장이나 theme file), accent 색이다. theme file은 palette의 hex, 범위가 정해진 role·state·shape·window 값과 `fonts`의 글꼴 이름을 받고, CSS나 간격·크기 token 값을 넣는 길은 없다.
11. 설치되지 않은 글꼴 이름이 저장돼 있어도 깨지지 않는다. 기본 stack으로 이어지고, 화면은 Not installed와 기본 글꼴을 쓴다는 안내를 보인다.
12. 한 모드의 theme만 바꿔도 다른 모드의 값은 그 모드의 theme 그대로다. 덮어쓰는 CSS는 한 모드에서라도 바뀐 변수를 두 블록에 다 쓴다.
13. theme의 모양에서 그림자·테두리·채우기는 layout의 간격과 box 크기를 바꾸지 않는다. 두꺼운 테두리는 box 안쪽으로 그린다. 표면 배경은 role과 state layer를 통해 그린다. style check는 component CSS의 표면 palette 직접 사용을 거절한다.

## 경계와 계약

- IPC channel `shell:themes-folder`(`lophnAppearance.openThemesFolder`): main이 themes 폴더를 OS 파일 관리자로 연다. desktop 창 본문만 부른다. appearance 값과 theme 목록은 core 설정에서 읽는다(route `settings/list`, event `settings` 변경(`StateChanged`)).
- IPC `shell:window-material`과 `shell:window-material-changed`는 desktop에 OS 창 재질 상태를 전달한다.
- theme file: `<data root>/themes/<id>.json`(위 "theme"). 설정 묶음 `shell.themes`의 항목이고 core가 폴더를 만들고 지켜본다. 창 바탕 그림 file도 같은 폴더에 둔다. boundary-catalog의 `shell`, `design-api`, `config`에 걸친다.
- 설정 key(core 선언 설정): `shell.mode`, `shell.light_theme`, `shell.dark_theme`, `shell.accent`, `shell.font`, `shell.font_custom`, `shell.font_weight`, `shell.code_font`, `shell.code_font_custom`, `shell.code_font_weight`, `shell.reading_font`, `shell.reading_font_custom`, `shell.reading_font_weight`, `shell.text_size`, `shell.density`, `shell.reading_width`(CSS가 아님), `shell.linux_glass`(기본 off). 모두 기본 값이 있고 없으면 기본으로 읽힌다. `*_custom`은 core가 길이(64)와 글꼴 이름 규칙을 검사한다. theme id는 core가 있는 theme인지와 그 모드의 것인지를 보고, accent는 `theme`이나 `#rrggbb`만 받는다.
- 문서 scheme: `lophn-shell://`, `lophn-app://`, `lophn-artifact://`만 CSS를 받는다. `lophn-app://`만 `data-lophn-locale`을 받는다.
- token 변수: preset이 덮는 변수는 위 표의 token이 이름이다. 앱은 `@lophn/ui/tokens.css`로 같은 변수를 쓴다.
- 저장 순서: 화면은 고르면 줄의 값을 먼저 바꿔 보이고 `shell.*` 설정을 한 줄씩 쓴다. 적용은 설정이 바뀐 event를 받은 main이 한다. 쓰기가 하나라도 실패하면 저장된 값을 다시 읽어 줄이 돌아간다. 읽기가 실패하면 오류 화면(다시 시도)을 보인다.
- 오류 code는 따로 두지 않는다. 틀린 값의 거절은 `settings/update`의 것이다(`settings.md`).

## 결정

- role별 그림자와 테두리를 그리는 값으로 관리한다. 같은 theme이 shell과 UI kit에서 같은 역할의 표면에 닿고, 굵은 테두리가 앱 box 크기를 바꾸지 않는다. (agent)
- 실제 창 재질은 OS API를 쓰고, Linux에서는 compositor와 사용자의 opt-in으로 적용한다. Wayland에서 lophn이 직접 blur를 요청하려면 Electron이 소유한 surface에 대한 지원이 필요하다. (agent)
- theme을 색 밖으로 넓힌다: 모서리 배율, card의 투명도와 blur, 그림자 색과 glow, 창 바탕(그림, gradient). 2026-11-10의 "override는 색 token 전부"를 고친다. 간격과 크기는 여전히 열지 않는다(그때 색 밖 token을 버린 까닭이 "간격·크기가 앱 화면을 깨뜨린다"였다). preset으로 저장하고 되돌리는 것은 theme file과 theme 고르기 그대로다. plugin이 CSS를 넣는 길은 두지 않는다. 버린 안: 모양 preset을 theme과 따로 고르는 설정 줄(theme 하나가 한 모양이 아니게 되어 사람이 어디서 무엇이 바뀌는지 알기 어렵다). (사람: 넓힌다·preset으로 되돌린다·CSS는 넣지 못한다·간격과 크기는 열지 않는다, 2026-11-29 / agent: 칸과 범위)
- 모양 값은 theme file의 role·state·shape·window 속성이다. 이유: `shadow.popover` 같은 token 값은 CSS 문자열이라 경로로 열면 injection 경계를 형식으로 지킬 수 없다. 칸마다 수와 hex만 받고 CSS는 lophn이 만든다. (agent, 2026-11-29)
- 11개 role을 두고 읽는 표면에 opacity 하한을 적용한다. card와 overlay의 효과를 별도로 정할 수 있고 hover 색은 글자색 layer로 그린다. (사람, 2026-12-02 / agent: 하한과 기본 세기)
- 창 바탕 그림은 CSS에 data URL로 넣지 않고 shell protocol이 `lophn-shell://desktop/themes/`로 내준다. 2026-11-29의 "data URL로 넣는다"를 뒤집는다. 이유: Chromium은 2 MiB를 넘는 CSS 변수 값을 버려서, 원본 약 1.5 MB 넘는 그림(요즘 바탕화면 사진 대부분)은 그림과 gradient가 함께 사라졌고 알림도 없었다. 같은 수 MB 글이 모드 블록마다 들어가 설정이 바뀔 때마다 문서마다 다시 넣었다. 버린 안: main이 그림을 줄여 2 MiB 안에 맞추기(화질이 바뀌고 큰 CSS는 남는다), 한도를 1.5 MB로 낮추기(사람이 그림을 직접 줄여야 한다). (agent, 2026-11-30)
- 처음 낸 Glass preset은 2026-12-01에 뺐다(사람). Neumorph, Brutal, CRT는 각각 여러 그림자, 그려낸 테두리, 질감과 text glow의 내장 예다. 창 재질은 theme file에서 고른다. (agent)
- 한 모드의 theme만 바꿔도 덮어쓰는 CSS가 두 블록에 그 변수를 다 쓴다. 이유: light 블록(`html:root`)이 token 정의의 dark 규칙보다 우선순위가 높아, light theme만 바꾸면 dark 모드에 light 글자 색이 섰다(Cool light + Warm dark에서 dark 바탕에 어두운 글자). (agent, 2026-11-29)

- 사람이 고르는 shell theme과 token override를 한다. 그동안 `ui-kit.md`가 비목표로 두었던 것을 이번에 하기로 정했다. 단 고르는 것은 preset과 설치된 글꼴 이름뿐이고 임의 token이나 CSS를 넣는 길은 없다. (사람, 0.2.0)
- 기본 Ink에서는 focus도 무채색이다. 이유: primary 단추는 검정·흰색인데 focus·selection·고른 표시가 파랑이라 화면에 accent가 둘로 보였고 사람이 accent가 blue인 줄 알았다. 버린 안: focus만 파랑으로 남기기. (사람, 0.13.0)
- link(`color.link`)는 accent에 묶지 않는다. 이유: link는 누르는 것을 알리는 뜻이라 Ink(검정) accent에서도 파랑이어야 한다. 버린 안: accent를 따라 link 색을 바꾸기(Ink에서 구별이 사라지고 값이 늘어난다). (agent, 0.2.0)
- preset은 기본 token 정의 밖에 따로 둔다. 이유: token 정의 안에 두면 CSS 변수 생성기가 preset까지 변수로 만들어 버린다. (agent, 0.2.0)
- 덮어쓰는 CSS를 만드는 규칙은 design에 둔다. 이유: main, gallery, test가 같은 규칙을 써야 하고 main은 design을 import할 수 있다. (결정자 기록 없음, 0.2.0)
- main이 core 설정의 사본을 따라 적용한다. renderer가 값을 읽어 main에 보내던 길과 theme file을 main이 직접 읽던 길은 없앴다. 이유: 설정은 화면 밖(명령, agent)에서도 바뀌는데 길이 둘이면 한쪽만 바뀐다. 0.2.0의 결정 "시작 때 값은 renderer가 core에서 읽어 main에 보낸다"를 뒤집었다. 첫 한 번은 기본 모양이 잠깐 보일 수 있다. (agent, 2026-11-11)
- Custom 글꼴 이름에 한글 같은 Unicode 글자와 숫자도 받는다. 문자열 밖으로 나갈 수 있는 글자는 여전히 받지 않는다. (agent, 0.2.0)
- 읽기(reading) 글꼴을 UI 글꼴과 따로 고른다. 이유: lophn은 문서와 긴 agent 대화를 오래 읽는 앱이다. 요청은 사람이 했다. (사람, 0.17.0)
- 읽기 글꼴의 선택지는 UI 글꼴 따르기(기본), Serif, Custom이다. Serif는 글꼴 파일을 싣지 않고 OS serif stack(Noto Serif KR, 나눔명조, Georgia 순)이다. 기본은 화면이 그대로다. (agent, 0.17.0)
- 굵기는 글꼴마다 본문 굵기만 바꾸고 강조·제목은 원래대로 더 굵게 둔다. 버린 안: 모든 글자를 고른 굵기 하나로(위계가 사라진다). (agent, 0.17.0)
- 설치된 글꼴 목록은 core나 main이 아니라 renderer가 Local Font Access로 읽는다. 이유: desktop 창은 기본 session이라 권한 handler 없이 사람의 클릭 없이도 읽힌다. 버린 안: main에서 `fc-list`(Linux만 된다). (agent, 0.17.0)
- 굵기는 style 이름과 PostScript 이름 끝을 같이 본다. 이유: 한국어 이름 글꼴은 style이 "굵은", "가는"처럼 OS 언어로 온다. (agent, 0.17.0)
- 기본 글꼴과 OS stack의 굵기는 고정 목록이다. 실은 글꼴은 400~600, OS stack과 목록에 없는 이름은 400·700. (agent, 0.17.0)
- 탭 줄 resizer·칸 divider·drop 표시는 끌기 신호라 `color.focus`를 쓴다. (agent, 0.13.0)
- 되돌릴 수 없는 일에만 danger 단추를 쓴다. 이유: 줄마다 채운 빨강이 서면 과하다(bookmark 줄의 Remove는 바로 지워도 secondary다). 앱이 되돌릴 수 있는 Deny·Skip도 secondary다. (agent, 0.13.0)
- 앱 화면의 언어는 appearance가 이미 앱 화면에 닿는 dom-ready 길로 보낸다. 새 preload API를 만들지 않는다. (사람, 0.10.2)
- 새 설정 key는 기본 값이 있어 data root를 옮기지 않는다. 저장 모양(`shell.font`의 custom과 `shell.font_custom` 이름)은 그대로라 예전에 쓴 이름은 목록에서 고른 값으로 이어진다. (agent, 0.17.0)
- 고정 머리는 scroll 칸 밖에 두고 `card-header`는 기본으로 칠하지 않는다. 2026-11의 "반투명 card 위 sticky 머리는 바탕을 비우고 뒤 내용에 blur"를 뒤집는다. 이유: 투명 창(Linux glass, vibrancy)에서는 Chromium이 backdrop-filter 결과를 아래 그림 위에 다시 합성해(SrcOver) 이미 반투명한 card의 alpha가 머리 자리에서만 커진다. KDE X11 mac-glass-dark에서 머리가 rgb(40,37,38), 카드가 rgb(69,46,44)인 띠가 되었다. 내용을 가리면서 같은 alpha를 지키는 합성은 CSS에 없다. 버린 안: 카드 paint를 머리 backdrop에서 빼기(띠는 사라지지만 머리 아래 글이 그대로 보인다), 머리 backdrop을 보정하기(alpha는 줄일 수 없다), scroll에 맞춘 mask(scroll 위치를 CSS로 읽는 장치가 필요하다). (agent, 2026-12-02)
- 앱 화면 바탕은 template이 복사하는 `src/surface.css`가 아니라 `@lophn/ui`의 `base.css`·`AppShell`이 host 신호(`--surface-app-canvas`)를 보고 정한다. 이유: 앱마다 복사한 파일이 그때의 정책(`--color-surface-base`)을 굳혀, 사람이 theme을 바꾸면 앱 화면만 따로 놀았다(사람이 가진 앱 열 개 모두). 앱이 바탕을 직접 칠하면 그 앱의 선택으로 둔다. (사람: 앱이 칠하지 않으면 lophn이 칠한다 / agent: 자리, 2026-12-02)

## 열린 것

- Linux native Wayland에서 창 뒤 blur를 직접 요청하는 기능은 열린 일이다. Chromium이 가진 Wayland surface와 연결에 요청을 붙여야 한다.

- 다른 desktop 창의 `data-theme`은 즉시 바뀌지 않는다. CSS 값은 모든 창에 바로 가지만 `data-theme`은 그 창이 설정을 다시 읽을 때 맞춘다.
- 이미 만든 xterm 터미널의 글꼴과 굵기는 새로 열어야 바뀐다.
- 언어를 고르는 설정은 없다. 앱 화면에 적는 `data-lophn-locale`은 en 상수다.
- 앱이 hex 색이나 글꼴 이름을 직접 쓰면 appearance가 닿지 않는다. 검사하지 않는다.
- 색은 background·accent preset 두 축이 아니라 모드별 theme 하나와 accent 색 하나로 고른다. theme은 syntax·터미널·diff·status 색까지 덮는다. 이유: 축이 둘이면 Tokyo Night 같은 theme이 어디까지 덮는지 사람이 알 수 없고, syntax와 터미널이 고정이면 그 theme처럼 보이지 않는다. 옛 warm·neutral·cool은 내장 theme이 되었고 설정은 data step으로 옮겼다. (사람: 모드별 theme, 2026-11-10 / agent: 축 합치기)
- 0.2.0의 "임의의 token 값이나 CSS를 넣는 길은 없다"를 뒤집어, theme file로 색 token 전부를 덮게 한다. CSS injection 경계는 값 형식(hex)으로 지킨다. 버린 안: Settings의 색 칸 몇 개만(사람이나 agent가 theme 하나를 file로 만들어 넣을 수 없다), 색 밖 token까지(간격·크기가 앱 화면을 깨뜨린다). (사람, 2026-11-10)
- accent는 아무 색이나 받고 명도만 옮겨 대비를 맞춘다. 고른 색과 조금 달라 보일 수 있다. 버린 안: 고른 색 그대로에 경고만(단추 글자가 안 읽힌다), preset만 늘리기(자유도가 낮다). (사람, 2026-11-10)
- theme file의 대비는 막지 않고 알린다. 이유: 사람이 일부러 적은 색을 lophn이 바꾸면 남의 theme을 옮겨 올 수 없다. (agent, 2026-11-10)
- theme file은 core가 아니라 shell main이 읽고 지켜본다. 이유: CSS를 만드는 것도 검사하는 것도 main이고, 색은 core가 쓸 데가 없다. renderer는 지금처럼 id만 보내고 main이 목록에서 찾는다. 버린 안: core route로 목록을 주기(protocol과 route가 늘고 renderer가 색을 실어 보내야 한다). (agent, 2026-11-10)
- 모드 설정 key를 `shell.theme`에서 `shell.mode`로 바꾸었다. 이유: theme은 이제 색 theme을 뜻한다. (agent, 2026-11-10)
