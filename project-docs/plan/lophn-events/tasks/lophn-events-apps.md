# lophn-events-apps

앱의 생성·보관·지움·시작·멈춤·못 씀, release의 준비와 activation과 실패, preview의 시작과 끝, rewind, activation 동의의 열림·닫힘, notice, lophn의 새 판을 `lophn` event로 낸다. 상태를 바꾸는 route는 정의의 `emits`로 적고, route 입력·결과로 모르거나 재전송에도 route가 성공하는 것(notice, activation 동의와 결과, 앱 상태 기록)은 그 사실을 아는 command 안에서 `lophnEvent`로 낸다.

- 단위: lophn-events (wave 2)
- 선행: lophn-events-names. route 칸 `emits`, `lophnEvent`, 이름 목록을 쓴다.
- 소유(이 task만 고친다):
  - `packages/protocol/apps/{apps,previews,releases,notice}.ts`
  - `packages/protocol/apps/calls/rewind.ts`
  - `packages/core/apps/notices/commands.ts`
  - `packages/core/apps/releases/activation/consents.ts`
  - `packages/core/apps/releases/commands.ts`
  - `packages/core/apps/runtime/commands.ts`
- 읽을 것:
  - architecture: `project-docs/architecture/event.md`(지키는 것 15·16·17·18, "앱 event"), `project-docs/architecture/app-call.md`(앱 상태와 앱 log), `project-docs/architecture/activation.md`, `project-docs/architecture/app-notice.md`
  - 제품 결정: `project-docs/products/roadmap/plugin.md` 모양 3 "듣기"의 "열 갈래"와 "없는 event를 더 낸다"의 첫 갈래, 이 계획의 `README.md`
  - boundary·module: `project-docs/boundary-catalog.yaml`의 `apps`, `app-releases`, `app-runtime`. `project-docs/module-catalog.yaml`의 `packages/core/apps`, `packages/protocol`
  - 본보기(code): 같은 file의 `changes` 선언, `packages/core/apps/notices/commands.ts`의 `NoticePosted` push, `packages/core/apps/releases/activation/consents.ts`의 `pushConsentEvent`
- 계약:
  - 쓰는 것: `packages/protocol/events/lophn.ts`의 `app.created`, `app.archived`, `app.deleted`, `app.started`, `app.stopped`, `app.unavailable`, `release.prepared`, `release.activated`, `release.activation_failed`, `preview.started`, `preview.ended`, `app.rewound`, `activation.consent_requested`, `activation.consent_closed`, `notice.posted`, `lophn.updated`(어느 route가 내는지와 payload는 `lophn-events-names` brief의 "event 목록"), route 칸 `emits`, `packages/core/storage/ledger/after-commit.ts`의 `lophnEvent`
  - 내놓는 것: `from: "route"`인 위 event마다 그 route 정의에 `emits`가 있어 `tools/check-events.ts`가 지난다. `from: "core"`인 것(`notice.posted`, `activation.consent_*`, `release.activated`, `release.activation_failed`, `app.started`, `app.stopped`, `app.unavailable`)은 그 사실이 정해지는 command 안에서 한 번씩 난다.

## 할 일

앱 event의 `workspace`는 늘 `{kind: "app", id: <app>}`이다(`lophn-events-names`의 "event 목록"). 아래 3·4·5의 일곱 event는 계약이 `from: "core"`다: route 입력·결과에 `app`이 없거나, 재전송에도 route가 같은 결과로 성공해 route `emits`면 두 번 난다.

1. 상태를 바꾸는 route 정의에 `emits`를 단다(`changes` 바로 아래). payload는 입력·결과에서만 읽고 내지 않을 때는 null이다. 근거: `lophn-events-names`의 "route 칸", `event.md` 지키는 것 17과 결정의 2026-11-14(선언은 route 정의에), boundary `apps`, `app-releases`, `app-runtime`.
   - `packages/protocol/apps/apps.ts`: `appCreate` → `app.created {app: output.id}`, `appArchive` → `app.archived {app: output.id}`, `appDelete` → `app.deleted {app: output.id}`.
   - `packages/protocol/apps/previews.ts`의 `appRecordPreview`에 둘: `preview.started {app: input.app}`는 `output.recorded && input.state === "ready"`일 때, `preview.ended {app: input.app}`는 `output.recorded && input.state === "exited"`일 때. 근거: `app-call.md` "preview", `event.md` 지키는 것 18(ready·끝은 supervisor가 `apps/record_preview`로 알린다).
   - `packages/protocol/apps/releases.ts`의 `releasePrepare` → `release.prepared`: `output.status === "prepared"`면 `{app: input.app, release: output.release.id, ok: true}`, `failed`면 `{app: input.app, release: null, ok: false}`(`failed` 출력에는 release id가 없다).
   - `packages/protocol/apps/calls/rewind.ts`의 `appRewind`(memory route, `dispatch.ts`가 handler 성공 뒤 낸다) → `app.rewound {app: output.app, rewind: output.id}`, `output.status === "applied"`일 때만. 근거: `app-call.md` "rewind".
   - `packages/protocol/apps/notice.ts`의 `noticesObserveVersion` → `lophn.updated {from: output.from, to: input.version, workspace: null}`, `output.changed`일 때만(fresh와 같은 판은 false라 내지 않는다). 근거: `lophn-events-names` 정한 것(`lophn.updated`는 core가 새 판으로 켜졌다), `app-notice.md`.
2. `notice.posted`: `packages/core/apps/notices/commands.ts`의 `pushPosted`에서 `NoticePosted` push 옆에 `lophnEvent(tx, "notice.posted", {notice: notice.id, app: notice.app, kind: notice.kind, workspace})`를 부른다. `workspace`는 `notice.app`이 있으면 `{kind: "app", id: notice.app}`, 없고 `notice.project`가 있으면 `{kind: "project", id: notice.project}`, 둘 다 없으면 null이다. `pushPosted`는 앱의 알림(`notices.post`)과 program 기록(`recordProgramNotice`, 다른 command가 자기 tx에서 부르는 것)이 모두 지나는 한 곳이라 줄 하나에 한 번 난다. 되돌아간 tx의 것은 `lophnEvent`가 싣지 않는다. 근거: `event.md` 지키는 것 16, `app-notice.md`, `lophn-events-names`의 "core의 내는 길"(`lophnEvent`의 예로 notice를 든다).
3. activation 동의: `packages/core/apps/releases/activation/consents.ts`의 `pushConsentEvent`에서 남지 않는 event push 옆에 `lophnEvent`를 부른다. `ActivationConsentRequested` → `activation.consent_requested {app, release}`, `ActivationConsentClosed` → `activation.consent_closed {app, release, outcome}`. 이 함수 하나가 세 자리를 다 덮는다: `activation.ask_consent`의 새 줄(같은 비교로 다시 물으면 `created: false`이고 이 함수를 부르지 않는다), `activation.consent`의 허락·거절, `activation.start`가 더 새 release를 시작하며 닫는 이 앱의 대기 줄마다의 `cancelled`. 이유: 두 route의 입력·결과에 `app`이 없고, `cancelled`는 한 route가 대기 줄 수만큼 낸다. 근거: `activation.md`, `event.md` 지키는 것 26.
4. `packages/core/apps/releases/commands.ts`:
   - `completeActivation`: 새로 확정하는 갈래 끝(`recordProgramNotice` 뒤, `return ok` 앞)에서 `lophnEvent(tx, "release.activated", {app: release.app, release: release.id, workspace})`. 같은 시도로 이미 `active`인 재전송 갈래(앞의 early return)는 내지 않는다.
   - `failActivation`: 같은 자리에서 `release.activation_failed {app: release.app, release: release.id}`. 이미 `failed`인 재전송 갈래는 내지 않는다.
   - 이유: `activation.complete`·`activation.fail`의 입력·결과에 `app`이 없고 응답을 잃은 재전송도 같은 결과로 성공한다. `activation.activate_previous`는 요청 줄만 남기고 driver가 같은 `start`·`complete`를 거치므로 따로 내지 않는다. 근거: `activation.md`, 본보기 같은 file의 `recordProgramNotice`.
5. `packages/core/apps/runtime/commands.ts`의 기록 command 셋에서 기록 event를 남기는 갈래 안(`tx.emit(...)` 바로 옆)에서만 `lophnEvent`를 부른다:
   - `recordStarted`(`!recorded(...)`): `app.started {app: input.app, release, mode: "live"}`. `release`는 `input.attestation.release`.
   - `recordStopped`(`!recorded(...)`): `app.stopped {app: input.app, release: input.release, mode: "live"}`.
   - `recordUnavailable`(`!sameAsLast(...)`): `app.unavailable {app: input.app, release: input.release, reason: input.reason.code}`. `summary`는 싣지 않는다.
   - 이유: 같은 관측의 재전송은 기록 event를 다시 남기지 않지만 route는 성공해 결과가 같다. 근거: `app-call.md` "앱 log"·앱 상태, `event.md` 지키는 것 15.
6. `node tools/check-events.ts`를 돌려 실패 목록에 이 task의 `from: "route"` 이름이 없는지 본다(다른 task의 이름은 wave 2가 끝날 때까지 남는다).
7. `project-docs/flows/`에서는 이 task가 내기를 더한 route와 event의 줄만 고친다(그 밖의 줄은 lead의 것이다). 각 flow에 step 한 줄("commit 뒤 lophn event `<이름>`을 낸다. id와 종류만 싣고 듣는 쪽이 없으면 내지 않는다")과 성공 outcome의 `observe`에 `event:AppEventPublished`를 더한다. 근거: `flows` skill "동작 순서·조건이 바뀜".
   - `areas/app-runtime.yaml`: `app-create`, `app-archive`, `app-delete`, `app-record-started`, `app-record-stopped`, `app-record-unavailable`(재전송은 내지 않음을 step에), `app-rewind-apply`(`applied`일 때만).
   - `areas/app-release.yaml`: `release-prepare`, `activation-complete`, `activation-fail`, `preview-record`, `activation-ask-consent`, `activation-consent`, `activation-start`(닫는 대기 줄마다 `activation.consent_closed` `cancelled`).
   - `areas/app-surface.yaml`: `notice-post`, `notice-record`, `notice-version-observe`.

### 정한 것

- `preview.started`·`preview.ended`는 `recorded`가 true일 때만 낸다: 지금 preview가 아닌 nonce의 알림은 상태를 바꾸지 않는다.
- `app.rewound`는 `applied`만 낸다: payload에 상태가 없고, `cancelled`는 되돌린 것이 없고, `unknown`은 되돌렸는지 모른다(듣는 쪽은 read로 맞춘다).
- `notice.posted`의 workspace는 notice의 앱, 없으면 project, 없으면 Home이다: 앱을 가리키는 program 기록(release 결과, 앱 멈춤)이 그 앱이 private일 때 Home 범위로 새지 않는다. 계약의 "앱 notice는 그 앱 workspace, core notice는 null"을 이렇게 읽는다.
- 같은 key의 notice 줄을 덮어써도(내용·시각을 바꾸고 안 읽음으로 되돌림) `notice.posted`를 다시 낸다: `NoticePosted`와 toast도 다시 뜨는 같은 사실이다.
- `app.started`·`app.stopped`의 `mode`는 늘 `live`다: `app.record_started`의 attestation은 live release만 받고(refine), preview는 `preview.started`·`preview.ended`가 낸다.
- `app.unarchive`, `app.connect_source`, `app.rename`, `activation.report`는 내지 않는다: 목록에 없다.

## 끝남

- `npm run check`가 통과한다.
- `node tools/check-events.ts`의 실패 목록에 이 task의 route event가 없다.
- 위험 test: 없음. 보이는 범위는 `lophn-events-names`의 port 한 곳이 `lophnEventScope`로 보고 그 test가 따로 있고, 여기서 싣는 workspace는 앱 id 그대로이거나 notice 행의 칸이다. 상태를 바꾸는 규칙은 고치지 않는다.
- 남지 않음: 없음(이름을 바꾸거나 지우지 않는다).

## 보고

`.claude/skills/orchestrate/brief-template.md`의 "보고"를 따른다.

- 바꾼 file
- 통과한 check(`node tools/check-events.ts`의 남은 실패 이름 포함)
- 등록할 것: 없음으로 본다. 생겼으면 적는다.
- 안 쓰게 된 export
- 정한 것: 위 "정한 것" 밖에서 정한 것
- 넘길 줄: 소유 밖에서 최소로 맞춘 곳(7의 flows 줄은 이 task의 일이라 적지 않는다)
- 계약 바꾸기 요청
- **무겁게 짠 것**: `무엇 / 왜 / 줄인다면 / 어디`. 없으면 "없음"
- **알려진 미완 동작**: `notices.observe_version`은 notices wiring의 `afterReady`에서 돈다. 그때 아직 떠 있지 않은 앱 process와 화면은 `lophn.updated`를 받지 못한다(안 구독자인 job은 받는다). 실제로 그런지 보고 적는다. 그 밖에 없으면 "없음"
