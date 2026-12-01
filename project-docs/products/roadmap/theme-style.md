# theme style: 진짜 유리 창과 넓은 모양(뉴모피즘, 브루탈리즘, 레트로 …)

상태: 창 안 표면, 모양 확장, macOS·Windows 11 유리, Linux 투명 opt-in을 구현했다. 지금 계약은 `architecture/appearance.md`와 change-log `theme-style`이 적는다. 아래는 계획 전 조사다.

남은 일은 단계 4b의 **Linux compositor에 직접 blur 요청**이다. KDE Plasma 6.6.6과 GNOME Shell 50.1의 Wayland, KWin 위 XWayland에서 Electron 투명 표면, tint, 최대화·크기 변경·불투명 fallback을 확인했다. 기존 Wayland surface와 연결은 Chromium 소유다. Wayland 직접 요청은 upstream 지원이나 Chromium 쪽 변경이 필요하다. X11의 KWin property는 별도 adapter로 검토할 수 있다. [Wayland protocol](https://wayland.app/protocols/ext-background-effect-v1) · [Chromium Wayland surface](https://github.com/chromium/chromium/blob/main/ui/ozone/platform/wayland/host/wayland_window.cc) · [KWin X11 구현](https://github.com/KDE/kwindowsystem/blob/master/src/platforms/xcb/kwindoweffects.cpp)

배경 문서: `project-docs/architecture/appearance.md`(지금 theme과 `shape`), `project-docs/products/roadmap/theme.md`(색 theme, 끝남), `project-docs/products/roadmap/plugin.md`의 "모양(theme)"(theme `shape`, 끝남).

## 사람의 말 (요지, 2026-11-30)

- macOS처럼 창 뒤 바탕화면이 비치는 유리가 되나. lophn agent가 "안 된다"고 했는데 우리 한계인가.
- Linux도 GNOME, KDE, Wayland까지 넣어서 본다.
- 글래스모피즘 하나가 아니라 뉴모피즘, 브루탈리즘 등 여러 스타일을 theme으로 만들 수 있게 넓힌다.

## 왜

lophn은 하루 종일 켜 두는 작업 화면이라 사람은 자기 데스크톱과 어울리는 모양을 원한다. 지금 theme은 색 전부와 모양 여섯 칸(모서리 배율, card 투명도, card 뒤 blur, 그림자 색, glow, 창 바탕)만 바꾼다. 그래서 다음이 안 된다.

- 진짜 유리: 창 뒤 바탕화면과 다른 창이 비치는 것. `appearance.md`의 비목표다.
- 창 안 유리도 끊긴다: 팔레트, menu, dialog는 불투명하고, 앱 화면을 열면 앱 바탕이 불투명하다.
- 뉴모피즘: 밝은 그림자와 어두운 그림자를 양쪽에 두고, 눌린 칸은 안쪽 그림자다. 지금은 그림자 색만 바꾼다.
- 브루탈리즘: 두꺼운 테두리, 흐림 없이 어긋난 딱딱한 그림자, 각진 모서리. 테두리 굵기와 그림자 위치를 못 바꾼다.
- 스큐어모피즘, Win95식 입체 테두리: 변마다 다른 테두리 색. 레트로 CRT: 스캔라인과 노이즈 질감, 글자 빛.
- 그 밖: 버튼과 card의 gradient 채우기, 종이 질감, theme에 어울리는 글꼴.

이 일은 CSS를 열지 않고 "모양 칸"을 넓혀서 한다. 사람이 CSS를 넣는 길은 여전히 없다(아래 "하지 않는 것").

## 지금 코드 (main `5d4618e95`, 제품 판 0.23.216)

### theme과 모양

- 모양 칸은 `packages/design/themes.ts`의 `ThemeShape`와 `SHAPE_LIMITS`이고, CSS는 `packages/design/appearance.ts`의 `shapeVars`가 만든다. 값은 범위 안의 수, hex, themes 폴더 안 그림 file 이름뿐이고, 이것이 앱 화면 guest로 가는 CSS injection 경계다(`appearance.md` 지키는 것 3).
- 내장 theme은 10개다. light는 `warm-light`, `neutral-light`, `cool-light`, `tokyo-night-day`, `glass`이고, dark는 `warm-dark`, `neutral-dark`, `cool-dark`, `tokyo-night`, `neon`이다. 모양이 있는 것은 `glass`와 `neon` 둘이다.
- test는 `packages/design/appearance_test.ts`, `packages/shell/main/desktop/core/initial-appearance_test.ts`, `packages/core/config/shell-settings_test.ts` 등 다섯이다. e2e에는 theme이 없다.

### 테두리와 그림자

- 테두리 굵기는 token `border.width`(1px, `packages/design/tokens.ts`, 변수 `--border-width`)다. design과 shell renderer CSS에서 `var(--border-width) solid …`가 약 275곳이고, 1px을 직접 박은 곳은 사실상 없다. theme은 이 값을 못 바꾼다.
- 그림자 token은 셋이다. `shadow.card`(기본 `none`, glow 자리, 3곳), `shadow.popover`(21곳), `shadow.dialog`(6곳). popover와 dialog의 offset과 반경은 `shapeVars` 안에 `0 4px 16px`, `0 16px 48px`로 박혀 있다. glow는 `0 0 0 1px <색>, 0 0 <size>px <색>` 고정 꼴이다. token 없이 `box-shadow`를 직접 쓰는 곳은 11곳이고, 모두 inset focus나 구분선, 또는 `none`이다.

### 표면

- `surface.*`는 floor, base, subtle, muted, shell 다섯이다. 쓰는 곳 수: base 204, muted 194, subtle 147, floating-surface 69, card 12, shell 9, floor 6.
- 반투명과 blur(`--surface-card`, `backdrop-filter: var(--surface-backdrop)`)를 쓰는 곳은 shell content card, Settings card, Home 대기 card, 고른 tab, 이렇게 넷뿐이다. design의 `Card`, 버튼, 입력 칸은 불투명한 `surface-base`/`surface-subtle`이다.
- 버튼: primary는 `ink-background`, secondary는 `surface-base`(hover `surface-subtle`)다. menu, popover, dialog, palette는 불투명 hex인 `--floating-surface`다.

### 창과 문서

- desktop 창 옵션은 `packages/shell/main/desktop/window.ts`에 있다. `frame: false`이고 `backgroundColor`는 `color.surface.shell`이다. `transparent`, `vibrancy`, `backgroundMaterial`은 없다. OS 분기는 macOS의 신호등 단추 위치 하나뿐이다.
- overlay(팔레트, menu, dialog)는 shell 창 위에 얹은 투명 `WebContentsView`다(`packages/shell/main/app-frame/electron-overlay.ts`, `overlay.ts`). 다른 문서라 `backdrop-filter`가 shell 문서를 못 흐린다.
- 보호 입력 창은 child modal `BrowserWindow`다(`packages/shell/main/secret-input/window.ts`).
- 앱 화면은 `<webview>` guest다. 앱 template의 `surface.css.tmpl`이 `html, body, AppShell`을 `surface-base`로 칠하고, host도 `webview-host.module.css`에서 `surface-base`다. artifact tab도 같다.
- Electron은 44.5.1이다(`packages/shell/main/package.json`). 패키지는 mac dmg(arm64), win nsis(x64), linux `.deb`(amd64)다.
- plugin 계약(`packages/protocol/plugins/`)에는 appearance 칸이 없다.

### 같이 고칠 bug

- 바탕 그림이 base64로 2 MiB(원본 약 1.5 MB)를 넘으면 Chromium이 `--window-wallpaper`를 무효로 만들어 그림과 gradient가 같이 사라진다. 이슈 `theme-wallpaper-over-2mib-dropped`. 고쳤다(0.23.217, change-log `theme-wallpaper-url`): 그림은 이제 `lophn-shell://desktop/themes/` 주소로 내준다.
- 그림 file만 바꾸면 다시 읽지 않는다. core는 `themes/`의 `.json`만 읽는다(`packages/core/config/store.ts`의 `ENTRY_SUFFIX`). `appearance.md` "열린 것".

## 플랫폼 사실 (2026-11-30 조사)

| | 창 뒤가 비침 | 뒤 흐림 | Electron에서 |
|---|---|---|---|
| macOS | 된다 | OS가 한다 | `vibrancy`, `setVibrancy`(실행 중 바꿈). macOS 26 Liquid Glass는 Electron 내장 API가 없고 native module(예: electron-liquid-glass, `transparent: true` 필요)이 있다 |
| Windows 11 22H2+ | 된다 | OS가 한다 | `backgroundMaterial`: `mica`, `acrylic`, `tabbed`. `setBackgroundMaterial`로 실행 중 바꾼다. `transparent: true`와 같이 쓰면 깨진다는 보고가 있고, frameless 창에서 안 먹었다는 보고도 있다 → spike |
| Windows 10 | 된다 | 없다 | 투명만. 흐림 없이 비치면 글이 안 읽힌다 |
| Linux X11 | 합성기가 있으면 된다(없으면 검다) | 합성기가 한다 | Electron API는 없다. KWin은 앱이 `_KDE_NET_WM_BLUR_BEHIND_REGION`을 요청한 창만 흐린다. picom은 사용자 설정 규칙을 따른다 |
| Linux Wayland | 된다 | 합성기가 한다 | 표준 `ext-background-effect-v1`(2025-05 wayland-protocols)을 KWin(Plasma 6.7)과 Mutter(GNOME 51)가 지원한다. 그러나 Chromium/Electron이 이 요청을 보내지 않는다. Chromium fork Helium이 patch로 보낸다. Electron 38.2부터 Linux 기본이 Wayland다 |

- `transparent`는 창을 만들 때만 정한다. 실행 중 켜고 끄려면 창을 다시 만들어야 한다. `vibrancy`와 `backgroundMaterial`은 실행 중에 바꾼다.
- 진짜 유리는 shell 문서의 바탕(`surface.shell`, 창 바탕 그림)이 투명해야 보인다. 그 위 card의 대비는 바탕화면이 무엇이냐에 달려 lophn이 보장할 수 없다.

## 고르는 것 (모양 칸 넓히기)

스타일마다 필요한 칸이다. 칸은 지금처럼 이름 있는 칸, 범위 있는 수, hex, 그림 file 이름만 받는다.

| 스타일 | 필요한 것 |
|---|---|
| 진짜 유리 | 창 재질(아래 단계 3), 투명 shell 바탕, overlay와 앱 화면도 유리 |
| 뉴모피즘 | 표면 층마다 그림자 둘 이상(위치 x·y, 반경, 색), 눌린·입력 칸의 inset 그림자, 바탕과 같은 색의 표면 |
| 브루탈리즘 | 두꺼운 테두리(2~4px), 흐림 0인 어긋난 그림자, radius 0, 고대비 색, 고정폭 글꼴 |
| 클레이모피즘 | 큰 radius, 바깥 부드러운 그림자와 안쪽 밝은 그림자 |
| Win95·스큐어모피즘 | 변마다 테두리 색(위·왼쪽 밝고 아래·오른쪽 어둡다), 질감 |
| 레트로 CRT | 반복 질감 그림(스캔라인, 노이즈)과 그 불투명도, 글자 빛(text glow), 고정폭 UI 글꼴 |
| gradient·오로라 | 버튼(ink)과 card 채우기의 gradient |
| 글래스, 네온, 플랫 | 지금도 된다 |

## 단계

1. **창 안 유리를 끊기지 않게 한다.** 그림 file만 바꿔도 다시 읽는다(그림을 주소로 내주는 일은 0.23.217에 했다). overlay의 떠 있는 표면이 theme의 opacity와 blur를 받게 한다. overlay 문서는 shell 문서를 흐리지 못하므로, overlay 뒤 shell 화면을 흐리게 다시 그리는 대신 floating 표면을 반투명 tint와 강한 glow로 그린다(spike: overlay `WebContentsView`에서 `backdrop-filter`가 창 내용까지 보는지). 앱 화면은 template의 바탕을 `surface-card`와 backdrop으로 바꿔 앱 바탕도 유리를 따른다. 이렇게 하면 template과 SDK가 바뀌므로 `sdk-note`가 필요하다.
2. **모양 칸을 넓힌다.** 같은 theme file `shape`에 칸을 더한다.
   - `elevation`: 층(card, raised = 버튼·tab, floating = menu·dialog, inset = 입력·눌림)마다 그림자 목록이다. 그림자 하나는 `{x, y, blur, spread, color, inset?}`이고 범위가 있는 수와 hex다. 지금의 `shadow`와 `glow`는 이 칸으로 합친다(옛 칸은 data step으로 옮긴다).
   - `border`: 층마다 굵기 0~4px와 변마다 색(bevel)이다. layout을 바꾸지 않도록 굵기는 실제 `border-width`가 아니라 inset 그림자로 그린다(`appearance.md` 지키는 것 13 그대로).
   - `fill`: ink 버튼과 card 채우기의 gradient(hex 2~4, 각도)다.
   - `texture`: themes 폴더의 반복 그림, 불투명도, 섞는 방식(정해진 목록)이다. 창 바탕 위, card 위 중 하나에 깐다.
   - `text`: 글자 빛(색, 반경)이다.
   - 이 칸들이 실제로 닿으려면 component CSS가 새 token을 써야 한다. 버튼, 입력, tab, card, design `Card`의 그림자와 테두리를 층 token으로 옮긴다(위 사용 수: `surface-base` 204곳 가운데 표면 역할인 곳). 새 token은 `@lophn/ui/tokens.css`로 앱에도 가므로 SDK 판과 `sdk-note`가 필요하다.
   - 내장 theme을 셋 더한다: Neumorph(light), Brutal(light), CRT(dark). 대비는 지금처럼 지킨다(지키는 것 8).
3. **진짜 유리 창: macOS와 Windows 11.** theme `shape`에 `window: { material: "none" | "glass", tint: 0~1 }`을 더한다. macOS는 `vibrancy`, Windows 11은 `backgroundMaterial: "acrylic"`(흐림이 강하다; mica는 바탕화면 색만 옅게 비친다)을 쓰고, shell 바탕 변수를 `tint`만큼만 칠한다. 실행 중 theme을 바꾸면 `setVibrancy`와 `setBackgroundMaterial`로 바꾼다. 쓸 수 없는 곳(Windows 10, Linux, 원격 폰 화면)에서는 같은 theme의 `wallpaper`를 쓴다. 그래서 유리 theme은 `wallpaper`를 대신할 모양으로 같이 적는다. Settings의 theme 줄은 "이 컴퓨터에서는 창 유리를 못 써서 바탕 그림을 씁니다"를 보인다. spike: frameless 창(`frame: false`)에서 acrylic과 vibrancy가 먹는지, 창 크기 조절과 최대화가 그대로인지.
4. **Linux.** 두 층으로 한다.
   - 4a: `material: "glass"`이면 Linux에서는 투명 창을 쓰는 opt-in이다(설정 한 줄, 다시 켜야 적용, `transparent`는 만들 때만 정해서다). 흐림은 합성기에 맡긴다. Hyprland나 picom처럼 사용자가 흐림 규칙을 둔 환경, KDE의 Force Blur 같은 확장에서 유리가 된다. 흐림이 없는 환경에서는 tint 하한을 높여 글이 읽히게 한다.
   - 4b(나중): Wayland `ext-background-effect-v1`(KWin, Mutter)과 X11 `_KDE_NET_WM_BLUR_BEHIND_REGION`을 lophn이 직접 요청한다. Electron이 표면을 쥐고 있어 native module로 될지가 불확실하다. Chromium/Electron upstream이 이 protocol을 받으면 그것을 쓴다. 4a를 써 본 뒤 spike 하나로 정한다.

단계 1과 2는 서로 기대지 않고 OS와 무관하다. 3은 1(투명 shell 바탕)에 기댄다. 4a는 3의 칸에 기댄다.

## 정할 것

1. **진짜 유리를 비목표에서 뺄지.** 빼면 `appearance.md`의 비목표와 대비 보장(지키는 것 8)을 "유리 창에서는 tint 하한까지만 보장"으로 고친다. 추천: 뺀다. macOS·Windows 11은 OS가 해 주고, 안 되는 곳은 바탕 그림으로 대신해 같은 theme이 어디서나 깨지지 않는다.
2. **Linux를 어디까지 할지.** 추천: 4a(투명 opt-in + 합성기에 맡김)까지 한다. 4b는 native module이 Electron 판마다 깨질 수 있어 유지비가 크고, upstream을 기다리는 편이 싸다.
3. **테두리 굵기를 열지.** 추천: 연다. 다만 inset 그림자로 그려 layout을 안 바꾼다. 실제 `border-width`를 열면 앱 화면의 크기 계산이 깨진다.
4. **theme이 글꼴을 가질지.** 브루탈리즘과 CRT는 고정폭 UI 글꼴이 스타일의 반이다. 추천: theme이 `fonts`(UI, 코드, 읽기)를 가질 수 있고, 사람의 글꼴 설정이 기본("theme 따르기")일 때만 쓴다. accent의 "theme 따르기"와 같은 꼴이다.
5. **앱 화면까지 유리를 따를지.** 추천: 따른다(단계 1). 앱이 바탕을 직접 칠하면 그 앱은 불투명하게 남는다. 이건 지금 hex를 직접 쓴 앱과 같은 규칙이다.

## 같이 고칠 문서

- `project-docs/architecture/appearance.md`: 비목표, 모양 표, 지키는 것 3·8·13, 결정(그림을 protocol로 내준다는 2026-11-29 결정 뒤집기), 열린 것.
- `project-docs/architecture/ui-kit.md`: 층(elevation) token.
- `packages/core/config/shell-settings.ts`의 `shell.themes` 설명: agent가 읽는 칸 설명이다.
- SDK guide와 앱 template(`sdk-note`).
- `project-docs/flows/`: theme 적용, 창 재질, Linux opt-in.

## 하지 않는 것

- 사람이나 plugin이 CSS를 넣는 길. 모양은 칸으로만 연다.
- 간격, 크기, layout을 바꾸는 칸.
- 움직임(animation, 전환 효과), 아이콘 묶음 바꾸기, 소리.
- 앱이 자기 theme을 내는 것.
- VS Code theme 바로 가져오기(theme.md와 같다).

## 출처 (플랫폼 사실)

- Electron `backgroundMaterial`: https://electronjs.org/docs/latest/api/structures/base-window-options
- Electron Wayland 기본(38.2+): https://electronjs.org/blog/tech-talk-wayland
- `ext-background-effect-v1`: https://wayland.app/protocols/ext-background-effect-v1
- Mutter 지원: https://www.phoronix.com/news/GNOME-Mutter-Background-Blur
- KWin은 앱이 요청한 창만 흐린다: https://bugs.kde.org/show_bug.cgi?id=425139
- Helium의 Wayland blur patch: https://github.com/imputnet/helium-linux/pull/461
- electron-liquid-glass: https://app.unpkg.com/electron-liquid-glass@1.0.1/files/README.md
- `transparent`와 acrylic이 부딪친다는 보고: https://github.com/pykeio/vibe
