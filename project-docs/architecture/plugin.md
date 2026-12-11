# plugin

plugin은 lophn 자체를 사람이 자기에게 맞게 넓히는 단위다. lophn의 화면 자리에 꽂고, lophn에서 일어난 일을 듣고, lophn이 일을 하기 앞에 끼어들고(hook), lophn이 모르는 harness를 붙인다. 사용자의 도메인(data, 업무 규칙, command, 화면)을 담는 것은 앱이고 plugin은 그 반대쪽, lophn의 화면과 동작을 넓힌다. plugin은 "lophn에 꽂는 것의 선언"이고 주인이 둘이다: 기계가 가진 plugin(data root의 폴더 하나)과 앱이 가진 plugin(앱 선언의 plugin 칸). 사람의 agent가 plugin을 쓰고 고치며, 사람이 그 지금 내용을 승인하기 전에는 아무것도 돌지 않는다.

## 문제

- lophn을 넓히는 일을 앱이 겸했다. 앱은 격리된 화면을 통째로 세울 수 있을 뿐이라 왼쪽 sidebar, session 줄, 대화 화면의 줄과 composer, harness 목록처럼 lophn이 그리는 자리에는 꽂을 길이 없었다. 새 harness 하나를 붙이려면 본체의 닫힌 표를 고쳐 새 판을 내야 했다.
- shell 화면의 등록이 셋(탭 kind, 오른쪽 sidebar panel 목록, 창 command registry)으로 흩어져 있었고 화면 안쪽(대화 줄, composer, 머리)은 등록 없이 component가 서로를 import했다. 바깥 것이 같은 자리에 설 길이 없었다.
- plugin code는 사람의 agent가 쓴다. 사람이 보지 않은 code가 shell 창이나 core 옆 process에서 사람의 env와 file 권한으로 돌면, agent가 만든 code의 실수가 사람의 data와 설정을 망친다.
- 넓히는 자리를 열면 plugin이 넘어질 때 누구 잘못인지(plugin, 계약, lophn) 가를 길이 없으면 고칠 사람(agent)이 헤맨다. lophn이 계약을 바꾸면 plugin이 말없이 깨진다.

## 목표와 비목표

- 목표: 내장 화면 부분과 plugin이 같은 slot registry로 선다. plugin이 넘어지면 그 자리만 내장으로 돌아가고 창은 선다.
- 목표: 사람이 승인한 내용만 싣는다. 내용이 바뀌면 다시 승인할 때까지 아무것도 싣지 않는다.
- 목표: 실패마다 주인과 갈래(`contract | plugin | host`)가 붙고 agent가 상태·실패·log를 읽어 고친다. 계약이 바뀌면 판과 옮기는 메모가 같이 나온다.
- 목표: 내장 harness와 plugin harness가 같은 등록과 같은 메시지 계약을 쓴다.
- 비목표: shell 자체(창 배치, desk, float, 접힘, 작업 표시줄의 틀, OS 창 틀, native menu, 보호 입력 창)를 plugin에 여는 것. lophn이 만든 상자(내장 sidebar panel, 내장 탭)를 고치거나 갈아 끼우는 것(보류).
- 비목표: plugin이 agent에게 tool이나 skill을 주는 것. agent가 쓰는 것은 앱 command와 skill, 로컬 tool([local-tool.md](local-tool.md)), MCP가 준다.
- 비목표: 받아 오는 길(catalog, 설치 동의, 판 올리기). 앱 마켓을 열지 않는 이유와 같다.
- 비목표: component의 격리(숨은 iframe, webview). 남이 만든 plugin을 받지 않으므로 치를 값이 없다. 폰에서 도는 plugin. plugin은 desktop 창의 것이고 폰에서 도는 것은 앱이다.
- 비목표: 걷어낸 System Extension 되살리기. 내장 기능을 plugin으로 쪼개 따로 켜지 않는다.

## 모델

### 앱과 plugin, 두 주인

| | 앱 | plugin |
|---|---|---|
| 무엇인가 | software: data, 업무 규칙, command, 화면 | lophn에 꽂는 것의 선언 |
| 화면 | 격리된 화면을 갖는다. 사람이나 agent가 열 때 뜬다 | lophn의 slot에 서는 것을 적는다: 앱 화면, 값, shell 창 안에서 도는 component |
| agent에게 | 공개 command와 skill을 준다 | 주지 않는다 |
| data | DB, file, 기계 사이 sync | 없다 |

- **기계가 가진 plugin**: `<data root>/plugins/<id>/` 폴더 하나다. 선언 `plugin.json`, 선택인 `ui` 입구(shell 창에서 도는 ESM), 선택인 `backend` 입구(core가 띄우는 자식 process), 그 밖 file. workspace 층이 없다(창과 harness는 기계의 것이다). 기계 사이에 맞추지 않는다: browser profile처럼 그 기계에서 사람이 승인한다. 다른 컴퓨터에서 쓰려면 폴더를 보내 그 컴퓨터에서 승인한다.
- **앱이 가진 plugin**: 앱 선언 안의 plugin 칸이다. 그 앱의 화면·값·command를 가리키는 선언뿐이고 shell 창에서 도는 code가 없다. 앱 release에 봉인되어 activation과 rewind를 같이 타고 앱의 상태(꺼짐, 보관, 지움)를 따른다. 앱과 같이 기계를 건넌다. 앱이 낼 수 있는 기여는 `sidebar_panel`, `command`, `tray`, `file_viewer`, `value`, `attachment_source`다.
- 앱이 가진 plugin은 기계를 건너오는 것이라 싣지 못하는 종류가 있다: 탭 kind, sidebar 보기, component, event 구독, hook, harness, 설정 값. shell 창에서 도는 code와 agent의 일을 막는 code는 그 기계에서 사람이 승인한 것만이다.

### 선언과 계약 판

- 선언은 JSON이다. shell과 설정 화면은 믿기 전에도 code를 돌리지 않고 선언만 읽어 무엇이 꽂히는지 안다.
- 기여는 모두 `contributes` 한 목록에 `kind`로 둔다: `sidebar_panel`, `tab_kind`, `command`, `file_viewer`, `sidebar_view`, `value`, `component`, `subscription`, `hook`, `harness`, `attachment_source`, `setting`(앱은 `tray`가 더 있다). 실패 한 줄이 기여 id 하나로 가리킨다. 탭 kind·command·harness·첨부 source의 id는 `plugin.<plugin>.<기여 id>`라 내장 id와 겹치지 않는다.
- 선언 검사는 schema, id 겹침, 주인에 맞지 않는 종류, `backend`나 `ui` 없이 오는 기여(값·구독·hook·첨부 source·adapter를 가진 harness는 backend, component·sidebar 보기·ui command는 ui), 빈 file match, slot 꼴에 맞지 않는 칸을 모두 모아 낸다. 폴더 안 경로는 상대 경로이고 `..`가 없다.
- 계약 판은 하나(`PLUGIN_CONTRACT_VERSION`, 지금 5.2.0)다. plugin은 자기가 쓴 판을 `contract`에 적는다. MAJOR가 3 이상이고 지금 판보다 높지 않을 때(4.0.0의 harness `terminal.skills` 변경과 5.0.0의 agent profile `session.title` 제거는 별도 migration이 필요함) 싣고, 깨진 선언은 schema 검사에서 거른다. 안 맞으면 그 plugin은 `invalid`이고 `contract`/`contract_version` 또는 `declaration_invalid` 실패다.

### 믿음과 켜고 끄기

```
<data root>/plugins/<id>/ ─ 발견(선언 읽기, 폴더 hash) ─ plugins.off, plugins.trust와 견준다
   off > invalid > untrusted > changed > on
   on이면: ui를 묶는다(묶기 앞뒤로 hash를 다시 잰다) ─ core가 plugins/bundle로 내주고 창이 싣는다
           backend가 있으면 승인 사본에서 자식 process를 띄운다 ─ 사본의 hash를 다시 잰다
   on이 아니면: 아무것도 싣지 않는다(backend를 멈추고 사본을 지운다)
```

- 폴더 hash는 폴더 안 file의 상대 경로와 내용 hash를 경로 순으로 이은 sha256이다. 점으로 시작하는 마디(`.git`, `.DS_Store`)는 뺀다. 폴더 밖(realpath 기준)을 가리키는 symlink가 있으면 그 plugin은 읽지 않는다.
- 믿음은 locked 설정 `plugins.trust`(`{plugin, sha256, at}` 목록)이고 사람만 바꾼다(`plugins/trust`, `plugins/untrust`. 기기 자격은 거절한다). 사람이 승인하는 것은 "그 폴더의 지금 hash"다. agent가 쓴 code를 agent가 스스로 믿게 하지 않는다. 로컬 tool의 `approvals.local_tool_trust`와 섞지 않는다.
- 켜고 끄기는 `plugins.off`(꺼 둔 plugin id 목록)이고 agent도 바꾼다: "빼고 다시 해 보기"를 agent가 한다. 끈 것이 다른 모든 상태보다 앞선다. 꺼져 있으면 믿었든 아니든, 선언이 맞든 틀리든 아무것도 싣지 않는다.
- 발견은 core가 뜰 때, `plugins/reload`, `plugins/trust`·`untrust`·`delete`·`set_enabled`, 설정 `plugins.*`가 바뀔 때만 한다. 폴더를 지켜보지 않는다: agent가 쓰는 도중의 반쯤 된 file로 다시 싣지 않고, 바꿔 끼우는 길은 `plugins/reload` 하나다.
- **승인 사본**: backend 자식과 core가 plugin 대신 띄우는 명령(표준 ACP harness의 명령)은 원 폴더가 아니라 `<data root>/plugin-copies/<id>/<sha256>/`에서 돈다. core는 승인한 hash의 내용을 복사하고 사본의 hash를 다시 재어 승인한 hash와 같을 때만 쓴다. 이미 있는 사본도 띄울 때마다(다시 띄울 때도) 다시 잰다. 복사하는 사이 바뀌었으면 띄우지 않고 그 plugin을 다시 읽는다(`changed`). 켜진 plugin은 지금 hash의 사본 하나만 두고 hash가 바뀌거나 꺼지거나 폴더가 사라지면 옛 사본을 지운다. 사본은 다시 만들 수 있는 것이라 data step이 없다.
- **ui 묶음**: ui 입구는 core가 자식 process에서 ESM 하나로 묶는다. 묶기 앞과 뒤에 폴더 hash를 다시 재어 승인한 hash와 다르면 그 묶음을 버리고 plugin은 `changed`가 된다. 묶음은 `lophn-shell://desktop/plugins/<id>/<sha256>/ui.js`(와 `ui.css`)로 창에 선다: 같은 origin이라 CSP를 넓히지 않고 믿는 자리는 core 하나다. `react`는 묶지 않고 창이 준 것을 쓴다(따로 묶으면 hook이 shell tree에서 돌지 않는다).
- 설정 값: 선언의 `setting` 기여(글, 수, 켜고 끔, 고르기)를 lophn이 설정 화면 plugin 목록의 그 plugin 밑에 form으로 그린다. plugin이 설정 화면을 그리지 않는다. 값은 `<data root>/plugin-settings/<id>.json`이고 선언에 맞지 않는 값은 기본값으로 읽는다. 바뀌면 창의 component와 backend가 새 값을 받는다. 기계가 가진 plugin만 선언한다.

- 설치본이 동봉한 Quick launch도 기계 plugin 목록에 서며 일반 plugin과 같은 UI 묶음과 on/off 설정을 쓴다. 설치 경로에 들어 있는 code만 신뢰하며 data root에 같은 id의 폴더를 두어도 싣지 않는다. Settings › Plugins에서 켜고 끈다.
- Settings › Plugins는 기계 plugin과 앱 plugin을 상태 행으로 보이고, 동봉되지 않은 기계 plugin은 `Delete`(`plugins/delete`)로 지울 수 있다. 앱 기여의 켜고 끄기와 tray 순서·자리(`left`/`right`, `shell.tray_positions`)도 Settings › Plugins에서 기여 id로 기억한다. 보관한 앱의 기여는 내려가고 다시 열면 기억한 설정을 쓴다. 앱을 지우면 그 앱을 가리키던 설정도 지운다.
- 앱 file viewer는 파일 경로를 앱 화면의 `path` 인자로 열고 그 앱의 `fs.read` grant를 검사한다. grant 밖의 file에는 열지 못한 이유를 보인다.

### slot registry

창 하나에 slot registry 하나가 있고 내장 화면 부분과 plugin이 같은 등록을 쓴다. 등록은 slot 이름, 주인(내장, plugin과 그 hash, 앱과 release), 기여, 앞뒤(priority), key나 조건, 그리는 것(component 또는 값 자리 spec)이다.

- **slot의 꼴 다섯**: `single`(앞선 하나가 선다), `list`(모두 줄 선다), `keyed`(key로 고른다: tool 이름, 확장자, 탭 kind), `chain`(조건으로 고르고 `next`로 다음 등록을 그린다), `wrap`(바깥부터 감싼다). 서는 순서는 priority가 높은 것, 같으면 내장, 그다음 plugin id, 그다음 선언 순이다.
- **더하는 자리와 바꾸는 자리**: slot마다 자리가 정해져 있다.
  - 더함(`add`): 오른쪽 sidebar panel(`shell.sidebar_panel`), 탭 kind(`shell.tab_kind`), 창 command(`shell.command`, 창 전체와 session 줄 menu), file을 여는 화면(`shell.file_viewer`), 왼쪽 sidebar 보기(`shell.sidebar_view`), session 줄 배지(`shell.session_badge`), 대화 첨부 source(`conversation.attachment_source`, 기계 plugin만), 작업 표시줄 tray(`shell.tray`, 앱과 기계 plugin). 이 자리의 plugin 등록은 priority를 0으로 내려 내장 위에 서지 못하고, 내장이 가진 key로 온 등록은 받지 않는다. 내장 것(panel 일곱, 탭 kind들, 표의 command, 내장 `file`·`cli` source)은 그대로 서고 plugin 것이 옆에 선다.
  - 바꿈(`change`): 대화 화면의 부분뿐이다. 메시지 줄(`conversation.message`, chain), 메시지 본문(`conversation.message_body`, wrap), tool 줄(`conversation.tool_row`, tool 이름으로 keyed), surface 줄(`conversation.surface_row`, `ui_surface`·`harness_widget`로 keyed), surface 부품(`conversation.surface_component`, catalog id와 component 이름으로 keyed), 머리 단추, 입력창 위 dock card, composer pill, 상태 줄(셋 다 list). 이 자리의 plugin은 내장 앞에 서거나 내장을 가릴 수 있다. 대화 화면은 탭 안의 내용이고 shell의 틀이 아니다.
  - shell 자체는 slot이 아니다. 열지 않는다.
- **사람이 고르는 자리**: file 화면은 같은 key에 여럿이 서고 탭에서 사람이 고른다. 고른 것은 확장자마다 기억하고 내장 viewer는 늘 선택지에 남는다. 왼쪽 sidebar 보기는 sidebar 머리의 dropdown으로 고르고, 고른 보기는 sidebar 열림과 같은 길(창이 같이 쓰고 다시 띄워도 남는다)로 기억한다. 고른 것이 사라지면 내장으로 돌아간다. plugin 보기는 묶는 기준·거르는 조건·순서만 돌려주고 줄은 lophn이 그린다(동기 순수 함수).
- **component는 정해진 것만 받는다**: slot마다 받는 값(그 줄의 ACP 항목, 그 session의 `SlotSession`, 설정 값)을 schema로 정하고 shell 내부 store를 주지 않는다. 대화 줄이 받는 것은 화면용으로 줄인 줄이 아니라 ACP 항목 그대로다. 메시지 chain의 `when.role`은 항목의 `actor`와 맞추고 다른 쪽이 보낸 메시지(`received`)는 role을 거르지 않는 등록에만 선다.
- **바꿔 끼우기**: 창은 켜진 plugin의 ui 주소(hash가 든다)가 바뀐 plugin만 다시 import하고 그 plugin의 등록만 한 번에 갈아 끼운다. 주소가 같으면(설정만 바뀌면) 등록은 그대로고 값만 바뀐다. 창을 다시 띄우지 않는다.
- **넘어지면 내장으로**: 등록마다 error boundary가 있다. plugin 등록이 그리다 던지면 그 등록은 빠지고 그다음 등록(내장)이 선다. 다시 실으면 빠진 표시가 지워진다. 내장 등록이 던지면 그 boundary만 비운다(돌아갈 다음이 없고 창 전체가 넘어지지 않게).
- 격리는 없다: component는 shell 창의 realm에서 shell과 같은 권한으로 돈다. 막는 것은 hash 승인, 넘어지면 내장으로 돌아가기, 끄는 길이다.
- icon: panel과 탭의 icon은 lophn icon 묶음의 이름 목록에서 고른다(plugin이 주는 SVG를 받지 않는다). harness icon만 plugin 폴더의 SVG이고 `<img>`로만 그린다(SVG 안 script가 창에서 돌지 않는다).

### 작업 표시줄 tray

- 기계 plugin은 `tray` 기여에 `position: left|right`와 `body.component`를 선언한다. 작업 표시줄에서 해당 쪽에 React component를 그린다. Props는 `workspace`, `settings`, 그리고 현재 desk에서 실행할 수 있는 `launchers`와 공통 `Button`이다.
- 앱의 `tray` 기여도 `position`을 선언할 수 있고 생략하면 오른쪽이다. 항목이 여는 popup과 앱의 상태 값은 `app-notice.md`를 따른다.
- 동봉 Quick launch는 왼쪽에 Terminal, Browser, App panel, Search 중 현재 workspace에서 쓸 수 있는 버튼을 등록한다. 개별 버튼과 고정할 앱은 plugin 설정에 저장한다.

### 값만 내는 자리

session 줄 배지와 대화 화면의 머리 단추, dock card, composer pill, 상태 줄은 값만 받는 자리다(`value` 기여의 `place`). 값을 내는 것은 기계가 가진 plugin의 backend(`set_value`)이거나 앱이고 lophn이 그린다.

- 값은 A2UI surface이고 창이 계획 `a2ui`의 renderer와 kit catalog로 그린다. 자리마다 쓸 수 있는 부품을 좁힌다(배지는 글·icon·상태 표시, 머리 단추는 단추·icon·글, dock card는 card와 배치 부품까지). 안 맞는 surface는 그리지 않고 `contract`/`value_invalid`다.
- 값은 core 메모리에만 두고 저장하지 않는다(tray 값과 같다). 하나에 16 KiB, 주인마다 500개까지다. 값의 대상은 session 하나이거나 없음이다. 대화 화면은 보고 있는 session의 값만 세운다.
- 값은 그 자리 slot에 등록이 선 기여의 것만 그리고 slot 순서로 선다: 꺼진 plugin의 값이 남아도 서지 않는다. 값이 없으면 빈 칸도 두지 않는다.
- 기계 plugin의 action은 backend 메시지로 간다. 앱은 자기 기여의 값만 쓸 수 있고 그 값의 action은 해당 기여에 선언한 자기 앱의 command로 간다. 값과 action은 이 컴퓨터의 core에서 읽고 보낸다(다른 컴퓨터의 session을 보고 있어도 같다).

### 대화 화면

lophn agent의 대화와 harness GUI는 한 화면을 쓰고, 그 화면은 slot으로 조립되어 있다. 틀의 넷(머리 단추, dock card, composer pill, 상태 줄)은 내장 항목도 등록이고 내장 priority가 plugin이 설 자리를 정한다(가로 줄은 plugin 기본값이 내장 조작 앞에, dock은 Waiting과 Queue 사이). 줄의 넷(메시지, 본문, tool, surface)은 내장 줄 그림이 내장 등록으로 서고 plugin이 `next`를 그리면 그 줄의 내장 그림이 선다. 이어진 tool call 묶음은 그 tool 이름에 plugin 등록이 앞서면 그 call만 묶음에서 빠져 혼자 slot 줄이 된다. 아직 session이 없는 새 대화에는 내장 항목만 선다. 폰의 대화 화면은 내장 그대로다.

- `conversation.background`: 현재 agent(`agent:<id>`), harness(`harness:<id>`), 기본(`*` 또는 생략) 순으로 등록을 골라 대화 화면 뒤쪽의 비대화형 배경 층을 그린다. 아직 session이 없는 새 대화에서도 `session: null`과 현재 `harness`·`agent`를 넘겨 바로 선다.
- `conversation.gutter_card`: 사람이 머리의 카드 메뉴에서 하나를 고른다. 대화 칼럼 옆에 카드를 넣을 공간이 있으면 오른쪽 여백에 두고, 좁으면 그 메뉴의 popover에서 연다. 카드 때문에 대화 칼럼 폭이 바뀌지 않는다.
- `conversation.agent_profile`: agent, harness, 기본 key 순으로 등록을 골라 답변 위 프로필과 같은 core에서 받은 call·reply의 보낸 쪽 프로필을 그린다. 받은 메시지는 보낸 session과 agent의 값을 받으며, 화면이 프로필 옆에 session 제목을 놓는다. 등록이 없거나 실패하면 기본 아바타와 이름을 그린다.
- `conversation.mention_chip`: 첨부 source ID를 key로 composer와 transcript의 칩 안쪽을 그린다. 내용 열기와 제거는 공용 칩이 처리한다.
- `conversation.composer`와 `conversation.composer_input`은 기계 plugin이 바꿀 수 있는 chain이다. 내장 composer 본문과 입력칸이 각 chain의 기본 등록이다. 새 대화에서는 `session: null`로 서고, archive한 대화는 입력 없이 안내를 보인다. 본문에는 입력칸·첨부·안내·옵션·전송·중지 부품과 현재 전송 상태를 준다. 입력칸은 host에 연결된 textarea props를 받거나 `next`로 내장 rich editor를 쓴다. slot 교체나 fallback 사이에 draft와 첨부는 host에 남는다. 전송·중지·단축키·slash 및 shell 명령은 기존 composer의 상태와 guard를 쓴다.

machine plugin UI의 `@lophn/agent/plugin-ui` hook은 승인된 plugin component가 현재 슬롯에서 받은 session 하나에 묶인다. 창은 대화 화면이나 받은 메시지의 보낸 쪽 프로필이 넘긴 session과 같은 객체일 때만 공통 session 메타데이터의 `title`·`kind`·`harness`를 읽기 전용으로 내준다. 슬롯에 session이 없거나 앱 기여가 서면 값은 `null`이다. 메타데이터는 열린 대화의 기존 읽기와 갱신을 쓰므로 그 창이 보고 있는 다른 기계의 대화도 같은 범위로 동작한다. 받은 메시지의 프로필은 host가 읽을 수 있는 보낸 session만 범위로 삼고 그 session의 변경을 따라간다. 제목 변경과 session 전환은 React context가 전달하며 component를 내려놓으면 context 구독도 끝난다. SDK는 세션 ID가 들어가는 조회나 앱 bridge, transcript, 쓰기 API를 제공하지 않는다. 승인된 plugin UI는 기존대로 창과 같은 realm에서 실행된다.

### backend process

```
core ─ fork(IPC, JSON 메시지) ─▶ backend 자식 (cwd = 승인 사본)
   core → backend: start, settings, event, hook, action, attachment_search, attachment_resolve, stop, harness.*
   backend → core: ready, hook_result, attachment_result, set_value, fail, harness.*
   stdout·stderr 줄 = 그 plugin의 log
```

- 믿고 켜진 plugin만 띄운다. env는 사람의 login shell env(plugin이 띄우는 CLI가 사람의 PATH에서 찾혀야 한다)에서 `LOPHN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`를 뺀 것이다. agent 자격이나 core의 내부 주소가 plugin code에 가지 않는다.
- backend가 core에 닿는 길은 위 메시지뿐이다. 계약 1판에서 backend는 lophn route를 부르지 못한다(plugin 자격이 없다).
- 10초 안에 `ready`가 없으면 `start_failed`다. 죽으면 1초, 4초, 16초 뒤에 다시 띄우고 5분 안에 네 번째로 죽으면 `failed`로 두어 `plugins/reload`나 켜기로만 다시 뜬다. 멈출 때 `stop`을 보내고 2초 뒤에도 살아 있으면 끈다.
- 돌지 않는 backend에는 보내지 않고 쌓아 두지 않는다. 답을 기다리는 메시지(hook, `harness.*`의 물음)는 돌지 않음·기한 넘김·도중 죽음·handler 던짐·취소로 가른 `unavailable`로 끝난다.

### hook

hook은 lophn이 일을 하기 앞에 plugin에 묻고 답을 기다린다. event의 길이 아니라 그 일을 하는 command 안의 호출이다([event.md](event.md)는 그대로 뒤 알림이다).

- 지점은 셋이다: `session.opening`(session을 띄우기 앞: env, 뒤에 붙일 인자, lophn agent의 system prompt 끝에 붙일 글), `turn.starting`(사람이나 다른 쪽의 메시지가 agent에 가기 앞: 붙일 글), `tool.before`(tool을 돌리기 앞: 입력 고치기). 셋 다 `deny`로 막을 수 있다.
- 닿는 깊이: lophn agent에는 셋이 다 선다. lophn agent의 loop는 agent runtime 자식 process에서 돌아 route `plugins/hook`(agent runtime의 machine 자격만)으로 core에 묻는다. lophn이 띄우는 harness agent(터미널 없는 background session, lophn이 여는 GUI 탭 팀원)에는 `session.opening`과 `turn.starting`이 서고 `tool.before`는 이 판에서 열지 않는다. 사람이 터미널에서 직접 돌리는 CLI, 사람이 새로 여는 chat 탭, GUI composer에 사람이 친 글에는 서지 않는다. 사람이 지켜보지 않는 turn(job)에도 같이 선다.
- 거는 것은 기계가 가진 plugin의 backend뿐이다. 켜진 plugin의 hook을 `order`, plugin id, 선언 순으로 하나씩 묻고 다음 hook은 앞이 고친 입력을 받는다. 첫 `deny`에서 멈춘다.
- 기한은 hook마다 `timeout_ms`(기본 2초, 0.1~10초)다. 넘기거나 process가 없거나 handler가 던지면 그 hook의 `on_error`대로 한다: `pass`(기본)는 건너뛰고 `deny`는 막는다.
- 고친 값은 칸마다 다시 검사하고 틀린 칸만 버린다(`contract`/`result_invalid`). 붙이는 글은 8 KiB까지다. hook은 tool의 입력 JSON Schema로 고친 입력의 구조를 검사하고, 실행기는 원래 schema로 custom 규칙까지 검사한다. 터미널에 치는 줄에 붙는 인자는 shell 따옴표가 필요 없는 글자뿐인 것만 싣는다.
- 잠긴 env: `LOPHN_*`, `LPN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`, 그리고 계정을 정하는 `CLAUDE_CONFIG_DIR`·`CODEX_HOME`은 hook이 고치지 못한다. 고치면 그 칸만 버린다. session의 계정을 hook이 고르지 못한다.
- hook은 더 막을 수만 있다. hook이 허락하거나 입력을 고쳐도 권한 규칙과 승인은 그 뒤에서 그대로 돈다. 사람이 승인하는 것은 고친 뒤 실제로 도는 입력이다.
- `session.opening`의 결과(막음 포함)는 session마다 한 번 묻고 그 session 동안 고정한다(core 메모리. core가 다시 뜨면 한 번 더 묻는다). 그래서 system prompt에 붙인 글이 turn마다 바뀌지 않는다.
- 한 일이 보인다: 막은 turn은 `configuration_unavailable`로 닫고 까닭("plugin <id>가 막았다")을 싣는다. 막은 tool call은 요청 행을 남긴 뒤 `not_executed`(`denied`)로 닫아 agent가 다른 거절과 같은 꼴로 받는다. `turn.starting`이 붙인 글은 사람의 말이 아니라 `<lophn-notice kind="plugin">`으로 붙는다. 막음·고침은 그 plugin의 log 한 줄, 기한 넘김·틀린 결과는 실패 한 줄(`hook:<point>`)이다.

### lophn event 듣기

기계가 가진 plugin의 `subscription` 기여는 `lophn` event 하나를 듣는다. 앱 event와 같은 약속이다: 선언한 구독만, 한 번, 저장 없이, 켜져 있는 동안만. backend가 돌지 않으면 그 event는 버리고 놓친 것은 read로 맞춘다. 이름은 앱·job·기다림·flow가 쓰는 같은 목록에서 `to: "reach"`인 것뿐이고(목록에 없는 이름의 구독은 그 기여만 실패로 남는다), 다른 컴퓨터에서 온 event는 받지 않는다. 발행 기록의 수에는 세지 않는다(다른 안 구독자와 같다).

### harness 붙이기

harness를 아는 곳은 core의 harness 등록 하나다. 내장 25개(GUI와 runtime은 다섯)와 켜진 plugin의 `harness` 기여가 같은 자리에 선다. 터미널 탭의 알아보기와 상태 점, hook 설치와 신호, Settings › Coding agents 목록, `<command> --gui`, 새 agent의 runtime 목록이 모두 이 등록을 읽고, 창·폰·다른 컴퓨터는 `coding_agents/list`로 data를 받는다(이 컴퓨터에 그 plugin이 없어도 다른 컴퓨터 session의 이름과 icon이 보인다).

- 등록에 서는 plugin harness는 `on`인 기계 plugin의 것뿐이다. 승인 안 됨·바뀜·꺼짐·계약 판이 다른 plugin의 harness는 알아보기, hook 설치, 신호 어디에도 쓰이지 않는다: hook 설치는 사람의 harness 설정 file을 쓰는 일이다.
- 붙는 깊이가 둘이다.
  - 선언의 data(`terminal`: 명령, process 알아보기, hook의 자리와 꼴, harness event → 신호 표, session id·이름·resume, skill 사본 자리 `skills`)만 있으면 터미널 탭에서 알아보고 hook으로 상태와 알림을 받는다. home 기준 자리는 상대 경로만이고, hook 꼴은 json·jsonc·managed json만 쓴다(나머지는 내장 하나에 맞춘 설치다). hook stdout은 쓰지 않는다.
  - `gui`까지 적으면 GUI와 runtime이 선다. 길은 셋이다: 표준 ACP를 말하는 harness는 선언(`acp.command`, `dialect: false`)만으로 core가 ACP helper로 띄운다. 방언이 있으면 backend가 helper에 방언만 준다(`host.harness.acp`). 자기 protocol을 쓰는 harness는 backend가 adapter 계약을 직접 채운다(`host.harness.register`).
- **메시지 계약**: GUI adapter 계약(model 목록 읽기, 띄우기, 입력, 멈추기, TUI로 넘기는 명령, 지난 session 목록, rewind 미리 보기, 탭 상태)은 process를 건너는 `harness.*` 메시지다. core 쪽 끝은 메시지로 닿는 harness를 adapter로 보이고, harness 쪽 끝은 메시지를 adapter 호출로 옮긴다. 내장 다섯도 core 안 loopback으로 같은 두 끝을 거친다. CLI는 harness 쪽이 띄우고(core가 stdio를 나르지 않는다), core가 동기로 읽는 run 값(session id, TUI 명령, 도는 일)은 harness 쪽이 밀어 둔다. 묻는 것마다 기한이 있다(띄우기 120초, catalog 30초, 멈추기 8초 등). 값의 검사는 plugin process의 경계에서 한다.
- **TUI 전환**: adapter의 TUI 명령은 실행 파일, argv, 선택 cwd와 자식 process env 또는 열 수 없는 이유다. launcher가 이 값으로 CLI를 띄운다. adapter는 TUI 자신의 종료 입력을 PTY에 보내고 core는 foreground가 떠난 것을 확인한다.
- **ACP helper**: 함께 쓰는 ACP client(전송, runtime, 상태 투영)에 방언을 끼워 adapter 하나를 만든다. 표준 방언은 ACP 명세의 기본이고 plugin의 방언은 그 위에 덮는다. 내장 antigravity도 같은 helper에 자기 방언을 준 한 줄이다.
- backend가 멈추거나 죽으면 그 harness의 adapter를 뗀다. 열린 run은 "plugin <id> stopped"로 끝난 turn을 보이고 탭은 열어 둔다. 판이 안 맞는 plugin harness는 등록에 없어 그 CLI는 터미널에서 그대로 돌고 GUI와 runtime만 없다.
- 터미널 shell 함수: GUI가 있는 plugin harness의 명령도 `--gui` 함수가 선다(명령 이름이 shell 따옴표가 필요 없는 글자이고 내장 함수와 겹치지 않을 때). 등록이 바뀌면 init file을 다시 쓰고 이미 열린 터미널은 다음 터미널부터 받는다.
- runtime: `runtime: true`이고 GUI가 붙은 plugin harness는 그 id가 agent 정의의 runtime이 된다. plugin을 끈 동안에도 그 runtime의 정의 file은 읽히고 session을 열 때 `unavailable`이다. 내장 `coding_*` agent는 내장 다섯에만 둔다.
- plugin harness는 계정 하나로 돈다(계정 칸과 계정 env가 없다).
- plugin harness의 GUI도 같은 대화 화면이고 그 harness만의 줄은 같은 plugin이 대화 화면 slot에 component를 세워 그린다.

### 첨부 source (`attachment_source`)

기계 plugin과 앱 plugin이 `attachment_source`로 `@` 탭과 `+` menu에 source를 더한다. `ui` 입구가 없어도 켜진 기여는 `conversation.attachment_source`에 등록된다. 기계 plugin은 backend로 답하고 앱은 활성 release에 선언한 read command로 답한다.

- **찾기와 풀기**: 사람은 그 source 탭이나 `+` menu에서 source를 고른 뒤에만 친 글을 그 source에 보낸다. 찾기(`plugins/attachment_search` → backend `attachment_search`, 기한 5초, 최대 20개)는 친 글과 한도만 넘기고, 풀기(`plugins/attachment_resolve` → backend `attachment_resolve`, 기한 10초)는 고른 `id`만 넘긴다(session·workspace·대화는 넘기지 않는다). 풀기는 고를 때 바로 수행해 draft에 받아 두고, 입력칸이나 보낸 말풍선의 칩을 누르면 본문을 plain 글로 미리 본다.
- **끌어 놓기**: sidebar에서 끌 수 있는 항목은 등록된 source와 항목 id, 표시 이름을 composer에 넘긴다. composer는 받아 붙일 때 source의 같은 resolve를 호출하고, 성공한 항목을 draft의 칩으로 넣는다.
- **경계와 한도**: 두 route는 이 컴퓨터의 사람만 부르며 기기 자격과 agent는 `forbidden`, 꺼졌거나 믿지 않은 plugin과 다른 종류의 기여는 backend에 묻지 않고 `not_found`다. 다른 컴퓨터의 session을 보고 있어도 사람이 앉은 컴퓨터에 등록된 source가 답한다. 풀기 본문은 UTF-8 code point 경계에서 16 KiB로 잘라 `truncated`를 세우고, `url`(http·https)이 없으면 `lophn-attachment:<source id>/<id>`를 `uri`로 둔다. 기한 넘김(`timeout`), 꼴 틀림(`result_invalid`), backend 중단(`process_exited`), handler 던짐(`handler_threw`)은 실패 자리 `attachment:<기여 id>`에 남고 `unavailable`로 답한다.
- **내용은 data다**: 풀린 글은 메시지의 `resource` block으로 실린다. lophn agent에는 `<lophn-attachment>` data tag(본문의 `<lophn-`·`</lophn-` 무력화)로, harness에는 adapter가 data 머리·끝 줄로 감싸(본문의 흉내 줄 무력화) 보낸다. plugin을 꺼도 이미 보낸 메시지는 저장된 본문 그대로 읽힌다.

### 실패와 log

```
창(boundary, 값 검사, 함수 호출) ─ plugins/report ─┐
core(선언, 묶기, backend, hook, event, harness) ───┴▶ 실패 한 줄·log 한 줄 ─▶ plugins/status·failures·logs (agent가 읽는다)
                                                     └▶ 설정의 plugin 목록에 상태 한 줄 (사람)
```

- 실패 한 줄: 언제, 갈래, plugin(또는 앱), 기여, 자리(slot 이름, `declaration`, `bundle`, `backend`, `hook:<point>`, `event:<name>`, `harness:<id>`, `attachment:<id>`), code, 글(redaction 뒤 2000자), trace, plugin hash, lophn 판, plugin이 적은 계약 판, 계약 판이 달라졌는지, 창.
- **갈래는 잡은 자리가 정한다.** `contract`: lophn이 경계에서 잡은 것(선언 검사 실패, 없는 slot, 계약 판, plugin이 준 값·결과가 schema와 안 맞음, 기한 넘김). `plugin`: plugin의 상자에서 난 것(plugin 등록이 그리다 던짐, handler가 던짐, process가 죽음, 시작 실패, 묶기 실패). `host`: 내장 등록이 던짐, lophn이 plugin에 준 값이 schema와 안 맞음, plugin이 꺼진 채 난 것.
- **경계의 값은 두 방향 다 검사한다.** lophn이 component와 함수에 주는 값도 같은 schema로 본다. lophn이 틀린 값을 줘서 plugin이 넘어진 것을 plugin 탓으로 적지 않는다.
- **빼고 다시 해 본다.** plugin 하나나 전부를 끄고 다시 그려 보는 길(`plugins.off`)을 agent가 쓴다. 끄고도 나면 `host`다.
- 같은 실패는 창 하나에서 (hash, 기여, code)마다 한 번만 올린다. log는 창의 console(부른 stack이 그 plugin 주소인 것)과 backend의 stdout·stderr다. 실패와 log file은 하나에 2 MiB이고 넘으면 돌린다.
- 읽는 것은 agent다(`lophn plugin status|failures|logs`). `plugins/reload`는 다시 읽은 뒤 창이 그린 첫 결과(그린 창 수와 실패)를 답으로 돌려준다. 사람에게는 설정의 plugin 목록에 켜짐, 넘어져 내장으로 돌아감, 꺼짐과 이유 한 줄뿐이고 log 화면을 만들지 않는다. plugin이 넘어졌다고 agent session을 저절로 열지 않는다.

### 쓰고 고치는 loop

plugin을 쓰는 것은 Home의 lophn agent다. Home만 `<data root>/plugins/`에 쓰고 project·앱 session은 Home에 넘긴다. agent는 지금 떠 있는 slot과 slot마다 받는 값(`plugins/slots`)을 읽고, 폴더를 쓰고, `lophn plugin reload`로 다시 싣고, 상태가 `changed`면 사람에게 승인을 부탁한다. 고칠 때마다 hash가 바뀌므로 사람이 다시 승인한다. agent가 승인하는 길은 없다. 내장 skill `write-plugin`이 이 loop를 적는다.

### 계약이 바뀔 때

plugin에 연 계약(선언의 꼴, slot이 받는 값, backend 메시지, hook 입출력, `harness.*` 메시지)은 lophn이 바꿀 수 있다. 바꾸는 변경은 판(`PLUGIN_CONTRACT_VERSION`)을 올리고 옮기는 메모(`migrate-sdk`의 `plugin-<x.y.z>.md`, 앱 SDK 메모와 같은 사슬)를 같이 낸다. 계약 schema의 hash를 판과 같이 잠가 두고 check(sdk notes)가 판을 올리지 않은 계약 바뀜과 빠진 메모를 막는다. 판이 안 맞는 plugin은 싣기 전에 걸러 `contract`/`contract_version`으로 남고, lophn 판이 오른 뒤의 `contract` 실패에는 "계약 판이 달라졌다"가 붙는다. 옮기기 전에도 화면 plugin은 내장으로 돌아가 창이 서고, plugin harness는 터미널에서 그대로 쓴다. 옮기는 것은 사람이 시킨 그 사람의 agent이고 lophn이 판이 올랐다고 session을 열지 않는다.

desktop의 A2UI 부품 slot은 agent의 선언을 검사한 뒤에 부품 단위로 그린다. 기계 plugin은 catalog를 늘리거나 앱 접근 범위를 바꾸지 않고 같은 props로 다른 renderer를 제공한다. `next`로 원래 부품을 그릴 수 있고, 잠금이 풀린 판에서 사람이 눌렀을 때 `onAction`으로 대화에 답한다. 자세한 계약은 [ui-surface](ui-surface.md)에 있다.

## 지키는 것

1. **승인하지 않았거나 바뀐 plugin은 아무것도 싣지 않는다.** 상태가 `on`(켜짐, 선언이 맞음, 승인한 hash와 지금 hash가 같음)이 아니면 ui를 묶거나 창에 싣지 않고, backend를 띄우지 않고, 값·hook·event 구독·harness 어디에도 서지 않는다. 창에 서는 묶음은 묶기 앞뒤로, backend와 plugin 명령은 승인 사본의 hash로 승인한 hash와 견준 bytes만 돈다.
2. **끈 것이 이긴다.** `plugins.off`에 있는 plugin은 믿음과 검사보다 앞서 `off`이고 아무것도 싣지 않는다.
3. **hook은 더 막을 수만 있고 잠긴 env를 바꾸지 못한다.** hook이 허락해도 권한 규칙과 승인은 그대로 돈다. `LOPHN_*`, `LPN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`을 고친 칸은 버린다. hook을 거는 것은 그 기계에서 승인한 기계 plugin의 backend뿐이다.
4. **backend env에 `LOPHN_*`가 없다.** backend 자식 process의 env는 사람의 login shell env에서 `LOPHN_*`, `ELECTRON_*`, `NODE_CHANNEL_FD`를 뺀 것이다. backend가 core에 닿는 길은 메시지뿐이다.
5. **믿음은 사람만 준다.** `plugins.trust`는 locked이고 사람 자격만 바꾼다. 기기 자격과 agent는 승인하지 못한다.
6. **더하는 자리에서 plugin은 내장을 가리지 못한다.** 내장 key로 온 등록은 받지 않고, 같은 자리에서 내장이 앞선다. 내장 상자의 안을 고치거나 갈아 끼우는 slot은 없다. shell 자체는 slot이 아니다.
7. **plugin이 넘어져도 창이 선다.** 넘어진 plugin 등록은 빠지고 다음(내장)이 선다. 내장 등록이 던지면 그 boundary만 빈다.
8. **경계의 값은 두 방향 다 같은 schema로 검사하고 갈래는 잡은 자리가 정한다.**
9. **shell 창에서 도는 code는 그 기계의 기계 plugin뿐이다.** 앱이 가진 plugin과 다른 컴퓨터에서 온 것에는 component가 없다.
10. **plugin은 폴더 밖을 쓰지 않는다.** 폴더 밖을 가리키는 symlink가 있는 plugin은 읽지 않고, plugin harness의 home 기준 자리는 상대 경로만이며, 사본 지우기는 사본 폴더 안에서만 한다.
11. **event는 켜져 있는 동안만 한 번 받는다.** 쌓아 두거나 다시 보내지 않는다.
12. **계약을 바꾸면 판과 메모가 같이 나온다.** check가 판을 올리지 않은 계약 바뀜을 막는다.

## 경계와 계약

- boundary: `plugin-host`(core 쪽), `plugin`(바깥 구현), `plugin-contract`(계약). harness는 `coding-agent-harness-api`, `harness-host-interface`.
- 폴더: `<data root>/plugins/<id>/plugin.json`(선언), 승인 사본 `<data root>/plugin-copies/<id>/<sha256>/`, 설정 값 `<data root>/plugin-settings/<id>.json`.
- 설정: `plugins.trust`(locked, 사람만), `plugins.off`.
- route: `plugins/list`, `plugins/status`, `plugins/failures`, `plugins/logs`, `plugins/slots`, `plugins/values`(읽기), `plugins/attachment_search`, `plugins/attachment_resolve`(읽기, 첨부 source), `plugins/trust`, `plugins/untrust`, `plugins/delete`(사람만), `plugins/set_enabled`, `plugins/reload`, `plugins/action`, `plugins/report`(창이 실패·log·등록 상태를 올린다. `StateChanged`를 내지 않는다), `plugins/bundle`(창에 묶음을 내준다), `plugins/hook`(agent runtime만). 기계 plugin의 code와 값은 이 컴퓨터의 창의 것이라 `plugins/trust`·`delete`·`bundle`·`report`·`values`·`action`·`attachment_search`·`attachment_resolve`는 기기 자격을 거절한다. 목록이 바뀌면 `StateChanged plugins`.
- CLI: `lophn plugin list|status|trust|untrust|delete|enable|disable|reload|failures|logs|slots`.
- backend 메시지: core → backend `start`, `settings`, `event`, `hook`, `action`, `attachment_search`, `attachment_resolve`, `stop`, `harness.*`. backend → core `ready`, `hook_result`, `attachment_result`, `set_value`, `fail`, `harness.*`. backend 입구는 `activate(host)`이고 host는 `on`(settings, event, hook, action, attachment_search, attachment_resolve), `setValue`, `harness.register`, `harness.acp`를 준다.
- hook 지점 `session.opening`, `turn.starting`, `tool.before`. 기여 칸 `timeout_ms`, `on_error: pass | deny`, `order`.
- slot 이름 `shell.*`, `conversation.*`. 값 자리 `session_badge`, `header_button`, `dock_card`, `composer_pill`, `status_item`.
- harness: id `plugin.<plugin>.<기여 id>`, `coding_agents/list`의 `owner`·`icon_svg`·`gui`·`runtime` 칸.
- 실패 갈래 `contract | plugin | host`와 code(`declaration_invalid`, `unknown_slot`, `contract_version`, `props_invalid`, `value_invalid`, `result_invalid`, `timeout`, `render_threw`, `handler_threw`, `process_exited`, `start_failed`, `bundle_failed`).
- 계약 판 `PLUGIN_CONTRACT_VERSION`, 메모 `migrate-sdk`의 `plugin-<x.y.z>.md`, 내장 skill `write-plugin`.

## 결정

- **앱과 plugin을 다른 단위로 둔다.** 2026-11-07의 "extension이라는 사용자 개념을 두지 않는다"를 뒤집었다. 앱은 사용자의 도메인을 담고 plugin은 lophn을 넓힌다. 버린 안: plugin을 새 단위로 두지 않고 lophn을 넓히는 앱으로 두기(격리된 화면만으로는 lophn이 그리는 자리에 꽂지 못한다). (사람, 2026-11-29)
- **주인은 둘이고 선언의 꼴은 하나다.** 앱이 가진 plugin은 앱과 같이 기계를 건너고, 기계가 가진 plugin은 맞추지 않는다(browser profile처럼 기계의 것이다). component는 기계가 가진 plugin만 싣는다: 기계를 건너온 code가 그 기계의 승인 없이 창 안에서 돌지 않게 한다. (사람: 주인과 기계 사이 정책, agent: component의 선)
- **믿음은 폴더 hash를 사람이 승인하는 것이고 로컬 tool의 원칙을 쓴다.** 설정은 `plugins.trust`로 따로 둔다: 섞으면 `/permissions` 화면과 plugin 목록이 서로의 줄을 보인다. (agent)
- **끈 것이 다른 상태보다 앞선다.** 꺼져 있으면 아무것도 싣지 않는다. 끄기는 agent도 한다: "빼고 다시 해 보기"를 agent가 하고, 믿지 않은 plugin은 켜도 서지 않는다. (agent)
- **backend는 승인한 내용의 사본에서 돈다.** 이유: 승인한 hash와 견준 뒤 원 폴더에서 import하면 그 사이 agent가 고친 code가 돈다(이슈 `plugin-backend-import-after-hash`). 사본의 hash를 다시 재므로 견준 bytes와 도는 bytes가 같다. 버린 안: 자식이 import한 file의 hash를 `ready`에 실어 견주기(import한 뒤라 한 번은 돈다). (agent)
- **폴더를 지켜보지 않는다.** 이유: agent가 쓰는 도중의 반쯤 된 file로 다시 싣는다. 다시 싣는 길은 `plugins/reload` 하나다. (agent)
- **slot registry 하나에 내장과 plugin이 같이 선다(DSH의 꼴).** 탭 kind, panel 목록, 창 command가 이 하나로 모였다. 창의 표에 있는 내장 command는 registry로 옮기지 않았다(shell main이 먼저 받는 key를 같은 표로 정한다). 창 하나의 registry와 실은 module, 보고 queue는 창 하나에 하나인 module 값이다: renderer realm 하나가 창 하나이고 React 밖에서도 읽는다(AGENTS.md "전역 mutable 상태"의 예외로 받음). (사람: 방향, agent: 모양)
- **바꾸는 것은 대화 화면의 부분뿐이다.** 더하는 자리는 panel·탭·command·file 화면·sidebar 보기·session 줄이다. 내장 상자를 고치거나 갈아 끼우는 것은 보류한다(조사에서 쓰는 plugin을 찾지 못했다). shell 자체는 열지 않는다. (사람, 2026-11-29)
- **값만 내는 자리는 a2ui의 renderer와 catalog로 그리고 자리마다 부품을 좁힌다.** 이유: 자리마다 값의 꼴을 따로 짓지 않고, code를 싣지 못하는 앱이 가진 plugin도 글과 tone보다 넉넉한 항목을 낸다. 값 자리 다섯은 `value` 한 종류의 `place`다(값의 꼴과 action 길이 같다). (agent)
- **설정은 화면을 열지 않고 값을 선언받아 lophn이 그린다.** (사람이 추천을 받음, 2026-11-29)
- **hook을 연다.** 2026-11-10의 "hook을 두지 않는다"를 뒤집었다. 첫 지점은 셋이다. 기계가 가진 plugin만 걸고, 기한을 두고, 더 막을 수만 있고, 한 일을 남긴다. harness agent의 `tool.before`는 열지 않는다(터미널 hook 길이 답을 못 한다). `session.opening`의 결과는 그 session 동안 고정한다. 막은 turn은 새 실패 이유를 만들지 않고 `configuration_unavailable`로 닫는다(새 이유는 화면·폰·SDK의 목록을 같이 고쳐야 한다). (사람: 열기와 첫 지점, agent: 모양)
- **lophn agent의 loop는 hook을 route로 묻는다.** 이유: loop가 core와 다른 process라 core 안의 hook runner를 직접 부르지 못한다. route는 agent runtime의 machine 자격만 받는다. (agent)
- **계약 1판에서 backend는 lophn route를 부르지 못한다.** 이유: plugin 자격을 두면 무엇을 부를 수 있는지의 범위를 새로 짜야 하고, 지금 쓰는 곳이 없다. (agent)
- **harness를 붙이는 길은 GUI adapter 계약 자체를 여는 것이고 ACP는 그 위의 helper다.** 내장 다섯과 plugin이 같은 계약과 같은 등록을 쓴다. 계약은 메시지로 다시 적었고 내장은 core 안 loopback으로 같은 두 끝을 탄다: 계약을 두 번 구현하지 않는다. loopback은 값을 검사하지 않는다(긴 replay가 느려진다, 검사는 plugin process의 경계). 버린 안: ACP를 말하는 harness만 열기(사람: "장기적으로는 gui adapter도 plugin으로 여는 게 좋지 않나", 옮기는 값은 길을 버릴 근거가 아니다). (사람, 2026-11-29)
- **닫힌 harness 표를 등록으로 바꿨고 id는 문자열로 열었다.** plugin harness id는 `plugin.<plugin>.<기여 id>`라 내장 id와 겹치지 않는다. runtime이 지금 쓸 수 있는지는 session을 열 때 등록이 정한다(꺼진 동안에도 사람의 정의 file은 버리지 않는다). (agent)
- **plugin harness icon은 `coding_agents/list`에 data URL로 싣고 `<img>`로만 그린다.** 이유: 다른 컴퓨터의 session도 data로 icon을 받고, shell protocol에 file 길을 새로 열지 않는다. 버린 안: `lophn-shell://` 주소로 내주기. (agent)
- **확인은 두 첫 사용자로 했다.** 내장 antigravity를 같은 ACP helper 위로 옮기기와, 녹화로 답하는 가짜 ACP harness plugin을 등록에 세우기. 처음 붙일 harness를 사람이 고르지 않았다. (agent, 2026-11-29)
- **계약이 바뀌면 판과 메모를 앱 SDK의 길로 낸다.** 옮기는 것은 그 사람의 agent다. (사람, 2026-11-29)
- **메모리에서 답하는 read도 route 목록에 오른다.** 처음 판에서 plugin의 read 여섯이 wiring에만 handler가 있고 route 목록에 없어 HTTP로 늘 `not_found`였다. 기동이 route 없는 read handler를 대조해 멈춘다(이슈 `wiring-read-without-route`). (agent)

## 열린 것

- plugin을 고칠 때마다 사람이 다시 승인한다. agent가 고치고 바로 보는 loop가 승인 한 번씩 끊긴다.
- 창이 없으면 `plugins/slots`의 지금 서 있는 등록이 빈다.
- plugin harness는 hook stdout을 쓰지 못해 stdout으로 막는 harness는 hook으로 붙이지 못한다. 계정은 하나뿐이다. 대화 안 widget을 내지 못하고, agent handoff와 탭 제목 다듬기는 내장 harness만 받는다.
- 승인한 plugin의 사본은 file 내용만 옮겨 실행 권한이 없다. plugin의 script는 node로 돌린다.
- 이미 열린 터미널은 새 plugin harness의 `--gui` 함수를 다음 터미널부터 받는다.
- plugin이 agent에게 tool을 주지 않는 것, 받아 오는 길이 없는 것은 열 계획이 없다.
