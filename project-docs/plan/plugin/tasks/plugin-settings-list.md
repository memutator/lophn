# plugin-settings-list

Settings에 plugin 목록 항목을 더한다: plugin마다 켜고 끔, 상태 한 줄(켜짐, 넘어져 내장으로 돌아감, 꺼짐과 이유, 믿지 않음, 내용이 바뀜), 사람의 hash 승인, 그 plugin 밑에 선언한 설정 값의 form. log 화면은 만들지 않는다.

- 단위: plugin (wave 2)
- 선행: plugin-contract
- 소유(이 task만 고친다):
  - `packages/shell/renderer/desktop/settings/plugins/`
  - `packages/shell/renderer/desktop/settings/model.ts`
  - `packages/shell/renderer/desktop/settings/settings-screen.tsx`
  - `tools/wireframes/pages/screens/settings-plugins.tsx`
  - `tools/wireframes/pages/screens/settings.tsx`
  - `tools/wireframes/drafts/settings-plugins/`
  - `packages/shell/renderer/desktop/settings/testdata/fake-screen.ts`
  - `packages/shell/renderer/icons/settings.ts`
- 읽을 것:
  - 계약: `packages/protocol/plugins/`의 `PluginEntry`(`state`, `problem`, `sha256`, `trusted_sha256`, `settings`), `setting` 기여의 칸, route `plugins/list`·`plugins/trust`·`plugins/untrust`·`plugins/set_enabled`, StateChanged `plugins`, 설정 key `plugins.settings`
  - 제품 결정: `project-docs/products/roadmap/plugin.md`의 모양 2(켜고 끄기는 사람이 한다, plugin 하나가 단위), 모양 3 "plugin의 설정"(정한 것 27: 화면 대신 값 선언), 모양 7 "사람에게는 상태 한 줄이다", "실제 쓰임 조사"의 Settings 줄. 설정의 plugin 목록은 두 주인이 같이 쓴다(모양 1). 앱이 가진 plugin 줄은 `app-declaration`이 채운다
  - architecture: `project-docs/architecture/approval.md`("사람의 허락이 드는 설정", 원격 기기는 로컬 신뢰를 주지 못한다), `extension.md`(hash 승인)
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `shell`, `design-api`; `project-docs/module-catalog.yaml`의 `packages/shell/renderer`
  - 본보기(화면): wireframe이 없다. 같은 묶음의 `packages/shell/renderer/desktop/settings/extensions/extensions-panel.tsx`(목록과 줄 행동), `desktop/settings/declared.ts`(`settings/update`로 쓰기), `desktop/settings/row-actions.tsx`, gallery `tools/wireframes/pages/screens/settings-pages.tsx`의 꼴을 따른다
- 계약:
  - 쓰는 것: core route `plugins/list`, `plugins/trust`, `plugins/untrust`, `plugins/set_enabled`, `settings/list`·`settings/update`(key `plugins.settings.<id>`), StateChanged `plugins`.
  - 내놓는 것: Settings 항목 id `plugins`(묶음 `system`). 다른 task가 기대는 것은 없다.

## 정한 것

- 승인된 wireframe이 없으므로 gallery에 먼저 그린 뒤 그 code를 renderer로 옮긴다(`ui-design` skill). 초안 CSS는 `drafts/` 안에만 둘 수 있으므로(check의 `kit`) 초안은 `tools/wireframes/drafts/settings-plugins/`에 그린다. 옮긴 뒤 이 폴더는 지운다.
- 켜고 끔 toggle은 `PluginEntry.enabled`로 그린다. 상태 한 줄은 `state`와 `problem`으로 쓴다. 그래서 `plugins.off`를 따로 읽지 않는다.
- 설정 값을 쓸 때는 `settings/list {keys: ["plugins.settings"]}`로 그 plugin 항목에 저장된 값을 다시 읽는다. 그 값에 바꾼 key 하나만 얹어 `settings/update`(`plugins.settings.<id>` set)로 쓴다. `PluginEntry.settings`(기본값이 채워진 값)를 통째로 쓰면, plugin이 뒤에 기본값을 바꿔도 사람이 고르지 않은 값까지 옛 기본값으로 굳는다. 쓰기 직전에 다시 읽는 것은 `declared.ts`의 `readEffective`와 같은 규칙이다.
- 이 항목은 `MACHINE_PANES`에 넣지 않는다. 다른 기계 범위에서는 "이 컴퓨터의 설정" 한 줄이다. plugin ui는 이 컴퓨터의 창에서 돌고, 다른 기기는 믿음을 주지 못한다(`approval.md`).
- 이 task는 기계가 가진 plugin 줄만 그린다. 앱이 가진 plugin 줄(`owner.kind: "app"`)은 `app-declaration`이 같은 목록에 더한다.
- [Trust]는 목록에서 읽은 `sha256`을 그대로 보낸다. 그 사이 내용이 바뀌어 `conflict`가 오면 "내용이 바뀌었다, 다시 보라"를 toast로 띄우고 목록을 다시 읽는다. 확인 dialog는 두지 않는다. `/permissions`의 로컬 tool 신뢰도 단추 하나다(`extension.md`).

## 할 일

1. 초안을 그린다(근거: `ui-design` skill "새 화면 만들기"와 "모든 화면의 규칙").
   - `tools/wireframes/drafts/settings-plugins/plugins-draft.tsx`와 `.module.css`에 고정 data로 그린다. design component를 쓴다: `Switch`, `Select`, `Input`, `EmptyState`, `ReadState`, 상태 표시, `RowActions`·`RowAction`·`RowMenu`.
   - `tools/wireframes/pages/screens/settings-plugins.tsx`가 그 초안을 page 둘로 낸다.
     - `settings-plugins`: plugin 다섯이 상태마다 하나씩이다(켜짐, 넘어져 내장으로 돌아감, 꺼짐, 믿지 않음, 내용이 바뀜). 검사에 걸려 서지 못한 `invalid`는 그 이유 한 줄이다.
     - `settings-plugins-form`: 설정을 선언한 plugin 하나를 펼친 상태다. text, number(min·max), boolean, choice가 하나씩이다.
   - `screens/settings.tsx`의 `pages`에 두 page를 더한다. title은 영어, description은 한국어 한두 문장이다.
   - 줄의 꼴은 아래와 같다. 오른쪽 끝 고정 열에 toggle이 있다. 그 왼쪽 행동 자리에는, 믿지 않음과 내용이 바뀜일 때 [Trust](행동 icon)와 … menu([Untrust])가 있다. 이름 아래에 상태 한 줄이 있다. 설정을 선언했으면 줄을 눌러 그 아래에 form을 편다. form의 줄마다 이름과 설명이 있고 값 control은 오른쪽 끝이다.
   - plugin이 없으면 `EmptyState` 한 문장이다(`<data root>/plugins/<id>/`에 폴더를 둔다).
   - `npm run wireframes`로 묶고 headless screenshot(Light·Dark)으로 본다.
2. 초안을 renderer로 옮긴다. 보고 다시 그리지 않고 code를 옮긴다.

   | 초안 | 갈 곳 |
   |---|---|
   | `drafts/settings-plugins/plugins-draft.tsx`의 목록·줄·form | `desktop/settings/plugins/plugins-panel.tsx`, `plugin-row.tsx`, `setting-form.tsx` |
   | `drafts/settings-plugins/*.module.css` | `desktop/settings/plugins/plugins.module.css` |
   | 고정 data | `desktop/settings/plugins/testdata/fake-answers.ts`(`plugins/list`, `plugins/trust`·`untrust`·`set_enabled`의 가짜 답, 같은 다섯 상태) |
   | 박아 둔 글 | `packages/design/i18n/catalog/settings.ts`의 `settings.plugins.*` key와 `settings.label.tab-plugins` |

   - 가짜 data를 대신할 source: `useCoreRead(<plugins/list route>, {})`(StateChanged `plugins`에 다시 읽는다)와 `useEventClient().core`. 근거: 같은 묶음의 `extensions-panel.tsx`가 `useCoreRead`로 읽는다.
   - `desktop/settings/plugins/model.ts`: 순수 규칙 셋이다.
     - `stateLineOf(entry)`: state와 `problem`에서 상태 한 줄의 message key와 tone을 고른다. `on`에 `problem`이 있으면 "넘어져 내장으로 돌아감"이다.
     - `formFieldsOf(entry)`: `setting` 기여에서 form 줄을 만든다.
     - `settingValueOf(field, raw)`: 받은 값을 선언의 type·min·max·choices로 본다. 맞지 않으면 null이고 쓰지 않는다.
   - `desktop/settings/plugins/actions.ts`: `setEnabled(core, plugin, enabled)`(`plugins/set_enabled`), `trust(core, plugin, sha256)`, `untrust(core, plugin)`, `setPluginSetting(core, plugin, id, value)`(위 "정한 것"의 다시 읽고 얹어 쓰기). 결과는 `SourceResult`다. 실패와 거절은 탭 위쪽 toast다.
3. `desktop/settings/model.ts`: `SettingsPane`에 `"plugins"`를 더한다. `SETTINGS_GROUPS`의 `system` 묶음에서 `diagnostics` 앞에 `{id: "plugins", label: "settings.label.tab-plugins", icon: settingsIcons.plugins}`를 둔다. `MACHINE_PANES`에는 넣지 않는다.
4. `desktop/settings/settings-screen.tsx`: `case "plugins"`가 `<div className={styles.panel}><PluginsPanel /></div>`를 그린다.
5. gallery를 옮긴 component로 바꾼다.
   - `screens/settings-plugins.tsx`의 두 page를 `SettingsFrame pane="plugins"`로 그린다(펼친 상태는 `steps`의 `click`).
   - `desktop/settings/testdata/fake-screen.ts`가 `fake-answers.ts`의 답을 `core.answers`에 더한다.
   - `tools/wireframes/drafts/settings-plugins/`를 지운다.
6. `packages/shell/renderer/icons/settings.ts`에 `plugins` icon을 더한다.
7. `project-docs/flows/`: 새 입구가 없다. 단추는 `plugin-body`가 쓴 route flow를 부른다. 새 page id(`settings-plugins`, `settings-plugins-form`)는 보고에 적는다. lead가 `plugins/trust`·`set_enabled` flow의 outcome `observe`에 단다.

## 끝남

- `npm run check`가 통과한다. `node packages/shell/renderer/build.ts`가 된다.
- 위험 test: 없음. 믿음과 값 검사는 core(`plugin-body`)가 판정하고, 이 화면은 route를 부를 뿐이다.
- 남지 않음: `ls tools/wireframes/drafts/settings-plugins`가 없다는 오류를 낸다. `grep -rn "plugins-draft" tools packages`가 0줄이다.
- (화면) `npm run wireframes`가 된다. gallery의 `settings-plugins`·`settings-plugins-form`이 옮긴 component(`desktop/settings/plugins/plugins-panel.tsx`)로 그려지고, 초안 screenshot과 같게 보인다.

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고" 꼴을 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것
  - `packages/shell/main/desktop/core/allowlist.ts`의 `RENDERER_MEMORY_ROUTES`에 `memory:plugins/trust`, `memory:plugins/untrust`, `memory:plugins/set_enabled`를 더한다.
  - 더한 i18n key 목록을 적는다.
  - 새 page id 둘은 flows `observe`에 쓴다.
- 안 쓰게 된 export
- 정한 것
- 넘길 줄
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 없으면 "없음"
