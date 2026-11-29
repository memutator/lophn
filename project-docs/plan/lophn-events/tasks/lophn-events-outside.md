# lophn-events-outside

바깥과 맞닿는 일(다른 컴퓨터의 붙음과 끊김, 받은 file, 받은 mail과 handoff, provider 계정의 상태 바뀜, 쓸 계정의 바뀜)을 `lophn` event로 낸다. 계정은 route의 `emits`로, 연결·file·mail은 그 일을 아는 core 자리에서 `ctx.lophnEvents`로 낸다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. route 칸 `emits`, `ctx.lophnEvents`, 이름 목록을 쓴다.
- 소유(이 task만 고친다):
  - `packages/core/remote/{links,mail-entry}.ts`
  - `packages/core/main/daemon/wiring/{remote,folder,mail}.ts`
  - `packages/core/lophn-agent/providers/commands.ts`
  - `packages/protocol/lophn-agent/providers.ts`
  - `packages/protocol/coding-agent/harness-accounts.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/multi-computer.md`, `project-docs/architecture/machine-a2a.md`(mail, handoff), `project-docs/architecture/folder-sync.md`(옮기는 file), `project-docs/architecture/remote.md`, `project-docs/architecture/event.md`(지키는 것 33·36)
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 "바깥과 맞닿는 일"과 "다른 roadmap과 맞닿는 곳" 8(계정의 상태 바뀜과 쓸 계정의 바뀜), 이 계획의 `README.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `remote`, `folder`, `models`, `harness-accounts`. `project-docs/module-catalog.yaml`의 `packages/core/remote`, `packages/core/folder`, `packages/core/harness-accounts`
  - 본보기(code): `packages/core/remote/links.ts`의 link 상태(`LinkStatus`, `link_ready` log), `packages/protocol/lophn-agent/provider-values.ts`의 `CREDENTIAL_STATES`·`UNAVAILABLE_REASONS`
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `machine.connected`, `machine.disconnected`, `file.received`, `mail.received`, `handoff.received`, `account.state_changed`, `account.activated`(payload와 내는 곳은 `lophn-events-names` brief의 "event 목록"), route 칸 `emits`, port `ctx.lophnEvents`
  - 내놓는 것: 위 일곱 event. 연결은 상태가 바뀐 순간에만 낸다(다시 붙기를 되풀이하는 동안 `connecting`은 내지 않는다). 계정 상태는 바뀌었을 때만 낸다(같은 상태를 다시 적는 것은 내지 않는다).

## 할 일

새 event는 모두 알림이다(이 계획의 `README.md` "정한 것"): 저장하지 않고, core가 듣고 일하지 않고, 화면 갱신은 지금 `StateChanged`가 그대로 맡는다. 다른 컴퓨터와 폰에 내주지 않는다(`event.md` 36, `REMOTE_ALLOWED_EVENTS`·`REMOTE_COMPUTER_EVENTS`는 그대로). 연결·file·mail·handoff는 그 사실이 서는 core 자리에서 `ctx.lophnEvents.publish`로, 계정은 route 정의의 `emits`로 낸다.

1. **다른 컴퓨터의 붙음과 끊김** (`packages/core/remote/links.ts`, `packages/core/main/daemon/wiring/remote.ts`). 근거: `remote.md` "컴퓨터끼리의 연결"(core가 명단의 다른 컴퓨터마다 link 하나를 든다. 두 컴퓨터는 서로에게 따로 link를 든다), `machines/list`의 link 상태 `connecting | connected | offline | update`.
   - `LinksDeps`에 `onPeerLost(machine: Id<"mch">): void`를 더한다(주석: "그 컴퓨터와의 link가 끊겼다. 붙어 있던 때만").
   - `report(link)`: 지금 `state.status === "connected" && was.status !== "connected"`에서 `onPeerReady`를 부른다(그대로). 그 옆에 `was.status === "connected" && state.status !== "connected"`이면 `deps.onPeerLost(link.body.machine)`를 부른다. 그래서 `connecting`·`offline`·`update` 사이를 오가는 동안은 아무것도 내지 않는다.
   - `drop(id)`: `links.delete` 앞에서 그 link의 `shown`이 `connected`였으면 `onPeerLost`를 부른다(빼기, remote 끄기, key 바꾸기로 닫는 link). `connection.close()`가 뒤에 상태를 내도 link가 표에서 빠져 `report`가 다시 부르지 않는지 보고, 부르면 한 번만 나게 맞춘다.
   - `wiring/remote.ts`의 `createLinks({...})`: `onPeerReady`에 `ctx.lophnEvents.publish("machine.connected", {machine, workspace: null})`를 더하고(지금의 `carry.ready`, `vaultSync.ready` 뒤), `onPeerLost: (machine) => ctx.lophnEvents.publish("machine.disconnected", {machine, workspace: null})`를 준다.

2. **받은 file** (`packages/core/main/daemon/wiring/folder.ts`의 transfers `arrived`). 근거: `multi-computer.md`(받은 file은 inbox에만 둔다), `folder-sync.md`(transfer). `packages/core/folder/transfers.ts`(소유 밖)는 고치지 않아도 된다: `createTransfersService`가 transfer 하나가 inbox에 다 내려와 `delivered`가 된 때 `deps.arrived(record, waiting)`를 한 번 부르고(이미 delivered면 부르지 않는다), 그 자리가 사실이 서는 곳이다.
   - `arrived(record, waiting)` 맨 앞에서 `ctx.lophnEvents.publish("file.received", {machine: record.from_machine, transfer: record.id, files: record.files.length, workspace: null})`. 이름, note, 경로는 싣지 않는다(`lophn-events-names`의 정한 것). 지금의 notice 기록과 session 깨우기는 그대로 둔다.

3. **받은 handoff** (`packages/core/main/daemon/wiring/folder.ts`의 replica `filesChanged`). 근거: `machine-a2a.md` "handoff note"(note는 `computers` 폴더의 `machines/<mch>/notes/<ses>.json`이고 폴더 길이 나른다), `folder-sync.md`의 note file과 지키는 것 25. 다른 기계의 file은 link·폰·같이 보는 폴더 어느 길로 오든 `replica.receive`가 받아 둔 뒤 `deps.filesChanged(path)`를 부른다(새로 받은 file마다 한 번).
   - `createReplica({... filesChanged })`의 처리기에서 `path`가 `machines/<mch>/notes/<name>`이고 `noteFileSession(name)`이 session을 주고 `<mch>`가 이 기계가 아니면 `handoffArrived(mch, session, path)`를 기다리지 않고 부른다(지금의 `filesArrived`, `scheduleScan`, `kickMail`은 그대로).
   - `handoffArrived`: `createFolderReader(computersRoot).read(path, NOTE_FILE_MAX_BYTES)`를 `decodeRecord(handoffFileSchema, …)`로 읽는다. `note.machine === mch && note.session === session`이고 `written_at`이 `handoff/list`의 나이 범위(7일 안, 5분 넘게 앞서지 않음) 안일 때만 낸다. 아니면 log 없이 넘긴다(`handoff/list`가 읽을 때 log를 남긴다).
   - workspace는 `projectHoldingIdentity(sql, note.identity)`(`packages/core/projects/lookups.ts`)가 준 project면 `{kind: "project", id}`, 없으면 null이다. project가 이 기계에서 private이어도 그 project를 싣는다: 보이는 범위가 `mayReachWorkspace`로 가린다.
   - `publish("handoff.received", {machine: mch, handoff: session, workspace})`. `handoff`는 그 note의 session id(`handoff/list`의 `session`)다. 같은 session의 note를 다시 쓰면 새 file이라 다시 난다.
   - `wiring/handoff.ts`(소유 밖)는 고치지 않는다: note를 쓰고 읽는 route만 있고 도착을 아는 곳은 folder의 받는 자리다.

4. **받은 mail** (`packages/core/remote/mail-entry.ts`, `packages/core/main/daemon/wiring/mail.ts`). 근거: `machine-a2a.md`(받는 기계는 mail id마다 한 번만 적용한다), flow `a2a-mail-receive`의 outcome. link 길(`a2a/mail`의 `mailHandler`)과 폴더 길(`ctx.mailInbox.apply`)이 둘 다 `applyFrom`을 지난다.
   - `MailEntryDeps`에 `received(event: {machine: Id<"mch">; mail: Id<"mal">; kind: "call" | "reply"; session: Id<"ses"> | null; workspace: Workspace | null}): void`를 더한다.
   - `applyFrom` 맨 앞(보낸 기계 검사 뒤)에서 `const fresh = !mailSeen(deps.sql, computer.machine, mail.id)`를 읽는다(`router/mod.ts`의 `mailSeen`). 같은 mail이 다시 오면(`repeated`) 내지 않기 위해서다.
   - `fresh`이고 `mail.kind`가 `call`이나 `reply`이고 적용이 성공했고 `delivery`가 `failed`가 아니면(`running`, `held`, reply의 `null`) `deps.received(...)`를 부른다. 두 자리다: workflow step report(`stepReport`가 받았다. session null)와 `calls/mail-apply`의 결과(`result.session`). `held`면 session은 null이고, 사람이 나중에 `mail/decide_hold`로 돌려도 다시 내지 않는다(도착은 한 번이다). step report 길이 `mail_seen`에 적는지 열어 본다: 적지 않아 다시 온 report reply도 `fresh`로 보이면 그 길이 "처음 적용했다"를 돌려주는지로 거르고, 가를 수 없으면 보고의 "알려진 미완 동작"에 적는다.
   - workspace: session이 있으면 `loadSession({sql: deps.sql}, session)`의 `workspace_kind`·`workspace_id`(둘 다 null이면 Home, null), 없으면 null.
   - `cancel`·`state`는 내지 않는다(`lophn-events-names`의 정한 것). 실패와 만료는 core가 실패 mail을 돌려보내는 일이라 내지 않는다.
   - `wiring/mail.ts`의 `MailEntryDeps` 객체에 `received: (event) => ctx.lophnEvents.publish("mail.received", event)` 한 줄.

5. **계정의 상태 바뀜** (`packages/protocol/lophn-agent/providers.ts`, `packages/core/lophn-agent/providers/commands.ts`). 근거: `plugin.md` "다른 roadmap과 맞닿는 곳" 8(계정의 상태 바뀜: `usage_wait`과 풀리는 때, `revoked`), 이 brief의 "계정 상태는 바뀌었을 때만". route의 `emits`는 입력과 결과만 보는데, 토큰 갱신(`RefreshProviderCredential`)은 성공할 때마다 `available`을 다시 적어 결과만으로는 바뀌었는지 모른다. 그래서 상태를 고치는 handler가 결과에 "바뀌었다"를 싣는다.
   - 결과에 `state_changed: z.boolean()`을 더한다(credential의 `state`나 `unavailable_reason`이 앞과 다르면 true): `RefreshProviderCredential`, `ReauthenticateProviderCredential`, `RecordProviderAvailability`. 지금 셋이 같이 쓰는 `providerOutput`에서 떼어 각자 결과를 둔다. handler(`commands.ts`의 `refreshCredential`, `reauthenticate…`, `recordAvailability`)는 `existing`과 저장한 값을 비교해 채운다.
   - 이 셋의 `emits`: `{event: "account.state_changed", payload: (input, output) => output.state_changed ? accountState(input.provider, credential, output.provider) : null}`. `credential`은 입력의 `credential`, 없으면 `output.provider.credential.id`(handler의 `findTargetCredential`이 고른 active credential)다.
   - `AddProviderCredential`의 `emits`: `output.outcome === "updated"`일 때만(회수·거절된 행을 다시 로그인해 `available`로 갱신했다) `credential = output.credential_id`로 낸다. 새 credential(`added`)은 상태가 바뀐 것이 아니라 내지 않는다.
   - `accountState`(같은 file의 작은 함수): `output.provider.credentials`에서 그 credential을 찾아 `{provider: input.provider, credential, state, reason: unavailable_reason, until, workspace: null}`. 못 찾으면 null(내지 않는다).
   - `provider`는 provider id(`pvd_…`)다.

6. **쓸 계정의 바뀜**. 근거: `plugin.md` 8의 "쓸 계정(active)의 바뀜", 두 route의 주석("새 session이 이 계정으로 고정된다", "새 session이 쓸 계정을 바꾼다").
   - `providers.ts`의 `ActivateProviderCredential`: `emits: [{event: "account.activated", payload: (input) => ({kind: "provider", provider: input.provider, harness: null, account: input.credential, workspace: null})}]`.
   - `packages/protocol/coding-agent/harness-accounts.ts`의 `UseHarnessAccount`: `emits: [{event: "account.activated", payload: (_input, output) => ({kind: "harness", provider: null, harness: output.harness, account: output.active, workspace: null})}]`. 입력의 `account`는 이름이나 email일 수 있어 결과의 `active`(`hac_…`, null은 사람의 기본 로그인)를 싣는다.
   - 성공한 command마다 낸다(같은 계정을 다시 골라도). 계정을 지워 active가 바뀌는 것(`RemoveHarnessAccount`, `RemoveProviderCredential`)은 내지 않는다(계약이 고른 route만).

7. **flows** (lead가 merge 때 고친다. worker는 아래 줄을 보고에 그대로 싣는다). 새 route, CLI, IPC는 없다. 결과 schema에 칸을 더하는 것은 실패 갈래를 바꾸지 않는다.
   - `project-docs/flows/areas/core-platform.yaml`의 `machine-links` steps에 한 줄: `"link가 connected가 되면 machine.connected, connected였던 link가 그 밖으로 가거나 닫히면 machine.disconnected를 발행자 lophn으로 낸다(Home 범위). connecting·offline·update 사이를 오가는 동안은 내지 않는다"`.
   - `project-docs/flows/areas/agents.yaml`의 `a2a-mail-receive` steps에 한 줄: `"처음 받은 call·reply mail이 받는 session에 들어갔거나(running, reply의 applied) 대기 목록에 섰거나(held) step report로 갔으면 mail.received(보낸 기계, mail, kind, session, 그 session의 workspace)를 낸다. repeated, failed, expired, cancel·state는 내지 않는다"`. `running`·`held`·`applied` outcome의 observe에 `event:AppEventPublished`.
   - `project-docs/flows/areas/agents.yaml`의 `handoff-list` 옆에 새 flow:
     ```yaml
     - id: handoff-arrive
       title: "다른 컴퓨터의 handoff note file이 이 컴퓨터의 받는 자리에 오면 handoff.received를 낸다"
       actor: system
       entries: [system:handoff-arrive]
       boundary: [folder, projects, events]
       code: [packages/core/main/daemon/wiring/folder.ts, packages/core/folder/replica.ts]
       steps:
         - "받는 자리가 다른 기계의 machines/<mch>/notes/<ses>.json을 받아 두면(link, 폰, 같이 보는 폴더) 그 file을 읽는다. 내용의 기계·session이 path와 같고 7일 안이며 5분 넘게 앞서지 않을 때만 낸다"
         - "note의 identity를 가진 이 컴퓨터의 project가 workspace다(없으면 null). handoff.received(보낸 기계, note의 session, workspace)를 발행자 lophn으로 낸다. 보이는 범위는 그 project가 call 정책으로 닿는 구독자다"
       outcomes:
         - id: published
           observe: ["event:AppEventPublished"]
         - id: skipped
           when: "file을 읽지 못했거나 path와 내용이 다르거나 나이 범위 밖이다"
           observe: []
       crosses_process: false
       docs: [architecture/machine-a2a.md, architecture/folder-sync.md, architecture/event.md]
     ```
   - `project-docs/flows/areas/app-runtime.yaml`의 `transfers-send` 뒤에 새 flow:
     ```yaml
     - id: transfers-arrive
       title: "다른 컴퓨터가 보낸 file이 이 컴퓨터 inbox에 다 내려오면 알리고 file.received를 낸다"
       actor: system
       entries: [system:transfers-arrive]
       boundary: [folder, events]
       code: [packages/core/folder/transfers.ts, packages/core/main/daemon/wiring/folder.ts]
       steps:
         - "이 컴퓨터로 온 transfer의 모든 file이 받는 자리에 있고 sha256·크기가 meta와 맞으면 inbox/<trf>/에 실행 비트 없이 내려놓고 delivered로 적는다. 이미 delivered면 ack만 한다"
         - "delivered가 된 때 한 번 file.received(보낸 기계, transfer, file 수)를 Home 범위로 내고, files_received notice를 남기고, 그 첨부를 기다리던 session을 깨운다"
       outcomes:
         - id: delivered
           observe: ["disk:inbox/<trf>/", "event:AppEventPublished", "event:NoticePosted"]
         - id: waiting
           when: "아직 오지 않았거나 맞지 않는 file이 있다. 다음 scan에 다시 본다"
           observe: []
       crosses_process: false
       docs: [architecture/multi-computer.md, architecture/folder-sync.md]
     ```
   - `project-docs/flows/areas/models.yaml`: `provider-token-refresh`, `provider-reauthenticate-credential`, `provider-availability-record` steps에 `"credential의 상태나 이유가 앞과 달라졌으면 account.state_changed를 낸다(결과의 state_changed)"`, `provider-add-credential`의 `updated` outcome에 같은 뜻, `provider-activate-credential`의 `activated` outcome observe에 `event:AppEventPublished`. `project-docs/flows/areas/harness.yaml`의 `harness-account-use` `ok` outcome observe에 `event:AppEventPublished`.

8. **문서** (lead가 고친다. 보고에 적는다). `remote.md` "컴퓨터끼리의 연결"에 link가 붙고 끊길 때 `machine.*`를 낸다는 한 줄, `machine-a2a.md`의 받는 쪽과 handoff note에 `mail.received`·`handoff.received` 한 줄씩. `event.md`는 `lophn-events-guide`가 고친다.

### 정한 것

- `machine.connected|disconnected`는 이 컴퓨터가 그 컴퓨터에 든 link의 상태로 본다: `machines/list`와 화면이 보이는 상태가 그것이고, 상대가 이 컴퓨터에 들어온 기기 연결은 그쪽 link다.
- 받은 mail은 처음 받은 call·reply가 이 기계에서 받을 곳을 얻었을 때(running, held, reply 적용, step report) 한 번 낸다: "받은 mail"은 도착이고, 실패·만료는 보낸 기계로 돌아가는 일이다.
- 다시 온 mail은 적용 앞의 `mailSeen`으로 거른다: `calls/mail-apply`는 다시 온 mail에 지난 결과를 그대로 돌려줘 결과로는 가를 수 없다.
- `handoff`는 note의 session id다: note는 session마다 file 하나이고 `handoff/list`도 그 id로 낸다.
- handoff note가 가리키는 project를 이 기계에서 찾지 못하면 workspace null로 낸다(계약 "없으면 null"). private이면 그 project를 싣는다: 범위가 가린다.
- 계정 상태가 "바뀌었다"는 credential의 `state`나 `unavailable_reason`이 달라진 것이다: `usage_wait`의 `until`만 늦춘 것이나 model 하나의 block만 바꾼 것은 상태 바뀜이 아니다.
- `account.activated`는 command가 성공할 때마다 낸다: 결과만으로 앞의 active를 모르고, 같은 계정을 다시 고른 것도 사람이나 agent가 "이것을 쓴다"고 한 일이다.

## 끝남

- `npm run check`가 통과한다(바꾼 package: protocol, core).
- 위험 test: 없음. data를 쓰거나 지우는 규칙을 바꾸지 않고(받는 자리, inbox, mail 적용은 그대로 두고 그 뒤에서 알리기만 한다) 권한 경계를 새로 긋지 않는다. 보이는 범위는 `lophn-events-names`의 `publish`가 본다.
- 남지 않음: 없음(이름을 바꾸거나 지우지 않는다. `providerOutput`을 떼어 쓰는 route가 없어지면 그 const를 지운다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다.

- 바꾼 file
- 통과한 check
- 등록할 것: 없음(새 wiring, port, export 목록이 없다). `lophn-events` wiring이 `folder`, `mail`, `remote` wiring보다 앞에 있어야 한다(`ctx.lophnEvents`를 build에서 읽으면). 뒤라면 `ctx.peek`으로 부를 때 읽었다고 적는다
- 안 쓰게 된 export: `providerOutput`처럼 떼어 낸 것
- 정한 것: 위 "정한 것" 밖에 정한 것
- 넘길 줄: 할 일 7의 flows 줄과 8의 문서 줄. 소유 밖 file을 고쳤으면 그 자리
- 계약 바꾸기 요청: 고정된 계약을 바꿔야 했으면 적는다(`account.state_changed`는 `from: "route"`이고 결과 칸 `state_changed`로 낸다)
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: 반드시 적는다: `RecordProviderAvailability`를 부르는 곳이 없어(flow `provider-availability-record`의 unclear) `usage_wait`과 `quota`·`plan_access`의 상태 바뀜은 아직 `account.state_changed`를 내지 않는다. 지금 나는 것은 토큰 갱신 실패(`rejected`·`revoked`)와 다시 로그인(`available`)뿐이다. 고치려면 model 호출의 실패 분류(`providers/failures.ts`)가 그 route를 부르는 길이 있어야 한다(이 계획 밖). 그 밖에 본 것
