# phone background carry: 폰이 앱을 열지 않아도 컴퓨터 사이 file을 나른다

상태: 2026-12-07 사람과 이야기한 뒤 agent가 썼고, 같은 날 사람이 "정한 것"의 추천안으로 가자고 해 branch `feat/background-carry`에서 계획 폴더 없이 바로 구현한다. `(agent)`로 적은 것은 agent가 근거를 적어 정한 것이다.
배경 문서: `project-docs/architecture/{folder-sync,multi-computer,remote,attention}.md`.

## 사람의 말 (원문, 2026-12-07)

> 그 mac theme file이 전송되지 않았거든 window로? 이거 왜 그런 지 좀 알아봐줘

> window랑 폰이랑 연결된 적이 왜 없어 , 앱에 들어가야만 연결이야? 그리고 remote 연결 자체도 한 적이 있을텐데?

> 왜 백그라운드로는 안 돼? 그리고 폰이 전송하는 게 vmi가 꺼져 있어서 fallback으로 mobile이 hub처럼 동작하는거야?

> 근데 우리는 event를 쓰는데 왜 주기 작업을 해야돼?

## 왜

한 PC에 Linux(MainHome)와 Windows(Window)를 dual boot하는 사람이 Linux에서 Windows로 theme file 넷을 `lophn send`로 보냈는데 닷새가 지나도 닿지 않았다. 두 기계는 같이 켜지는 일이 없어 직접 연결로는 못 가고, custodian(Hub, 폰, 사람의 폴더)이 들어 날라야 한다.

| 시각(KST) | 일 |
|---|---|
| 12-02 23:00 | MainHome이 보냄(`trf_01m8vgxtxbkyvgyxxjpc88mrzd`). Hub(`vmi3768829`)의 마지막 manifest가 1초 전이고 그 뒤로 Hub는 꺼져 있다 |
| 12-03 ~ 12-05 | MainHome이 켜진 동안 폰 앱이 붙은 기록이 없다 |
| 12-05 19:27 | Window가 켜졌고 폰이 Window를 만났다(Window의 manifest를 MainHome에 날라 왔다). 폰은 아직 그 file을 들지 않았다 |
| 12-06 15:54 | 폰 앱이 MainHome에 붙어 그제야 file을 받아 갔다(`transfers/phone-pulls.json`) |
| 그 뒤 | 폰과 Window가 다시 만나지 않았다. file은 폰에서 기다린다 |

폰은 나를 수 있었지만 앱이 앞에 있을 때만 나른다. 그래서 "보낸 컴퓨터가 켜진 동안 앱을 열기"와 "받는 컴퓨터가 켜진 동안 앱을 열기"가 그 순서로 일어나야 닿는다. 사람은 이 순서를 모르고, 알아야 할 이유도 없다. dual boot와 노트북처럼 컴퓨터가 번갈아 켜지는 사람에게 폰은 늘 곁에 있는 유일한 custodian인데, 지금은 앱을 열 때만 일한다.

## 지금 코드

- 폰은 앱이 background로 가면 모든 link를 멈춘다(`computers.pause()`, `packages/mobile/src/data/hooks.tsx`). socket을 일부러 닫지는 않고 다시 붙기를 멈춘다. 오래 두면 OS가 socket을 죽인다.
- 나르기(`packages/mobile/src/apps/carry/`)는 그 link를 탄다. 계기는 link가 붙을 때, 컴퓨터의 `StateChanged{carry_files}`, 붙어 있는 동안 5분마다, Wi-Fi가 돌아올 때다. 모두 link가 열려 있어야 한다.
- 나르는 길 셋(link, 폰, 사람의 폴더)은 늘 같이 돈다. Hub가 꺼졌다고 폰이 대신 켜지는 fallback이 아니다(`folder-sync.md` "옮기는 길 셋").
- push: core가 Expo Push를 직접 부르고 폰은 `expo-notifications`다. 지금 push는 사람에게 보이는 알림에만 쓴다(`attention.md`). 폰을 push로 깨워 일을 시키는 길은 없다.
- 폰을 push로 깨우지 않는다는 결정은 폰 기능(위치 등)을 사람 모르게 읽지 않으려는 것이었다(`remote.md` 결정, 2026-11-21 "background 일은 이 일에서 뺀다"). 나르기를 두고 정한 것은 없다.

## 방향

event를 push로 나른다. 주기 작업(정해진 간격으로 깨기)은 두지 않는다. lophn은 이미 "나를 것이 생겼다"를 event(`StateChanged{carry_files}`)로 알리는데, 그 event가 열린 link로만 가서 background 폰이 듣지 못하는 것이 문제다. push가 그 event의 통로가 된다.

```
컴퓨터: 보이지 않는 push {kind: "carry", host} ──▶ 폰이 잠깐 깸
  │                                                │
  ├ 자기 manifest를 새로 냄(보낼 것이 생김)              ├ 깨운 컴퓨터 하나에 붙음
  └ core가 켜짐(폰이 이리 올 file을 들었을 수 있음)       ├ carryWith 한 번
                                                   └ 끊고 다시 잔다
```

- 이번 일이라면: MainHome이 보낼 때 폰이 깨서 받아 가고, Window가 켜지는 순간 폰이 깨서 넘긴다. 사람은 앱을 열지 않는다.
- 앱을 열면 나르는 지금 길은 그대로 둔다. push가 빠지거나 늦어도 다음에 앱을 열면 나른다.
- push 글에는 무엇을 나르는지 싣지 않는다. `host`와 `kind`뿐이다(`attention.md` 지키는 것 1과 같다).
- 폰이 깨어 쓰는 시간은 OS가 정해 짧다. 큰 file은 한 번에 다 못 나를 수 있고, 다음 계기나 앱을 열 때 이어 나른다. 데이터 요금제에서의 file 크기 상한(`cap`)도 그대로 따른다.

## 단계

1. **컴퓨터가 보낸다.** 계기는 둘이다. 하나는 자기 manifest를 새로 냈을 때다(transfer, staged 설정, ack, 앱 data처럼 다른 컴퓨터로 갈 것이 생김). 다른 하나는 core가 켜졌을 때다(폰이 이 컴퓨터로 올 file을 들고 있을 수 있다). 받는 쪽이 아직 그 transfer를 몰라도 깨우도록 "받을 file이 있을 때"가 아니라 "켜졌을 때"로 잡는다. push token이 있는 폰마다 보이지 않는 push를 보내고, 지금 앞에 있는 폰(presence `focused`)에는 보내지 않는다. 폰 하나에 10분에 한 번까지로 묶고, 그 사이의 계기는 10분이 찰 때 한 번 보낸다. fake push server로 확인한다.
2. **폰이 깬다.** data만 실은 push를 받으면 background task가 돈다. 앱이 앞에 있으면 아무것도 하지 않는다. 깨운 컴퓨터(`host`) 하나에만 link를 따로 열고 `carryWith`를 한 번 돈 뒤 닫는다. 앱 process가 살아 있으면 같은 carrier 줄을 타서 앞의 나르기와 겹치지 않는다.
3. **보이는 것.** 보낸 쪽 `transfers/status`와 Transfers & Share가 "폰이 들었고 받는 컴퓨터가 켜지면 폰이 깨어 넘긴다"를 말한다. 폰 Settings의 carry 칸에 background로 나른 마지막 때를 보인다.

## 정한 것 (2026-12-07, 사람이 추천안으로 가자고 함)

- background 일은 나르기에만 연다. 위치 같은 폰 기능의 "앞에 있을 때만" 결정은 그대로 둔다. 나르기는 사람의 폰 data를 읽지 않고 서명된 file을 옮길 뿐이라 같은 걱정이 없다.
- 알림을 끈 사람의 폰도 깨운다. push token을 알림 설정과 떼어 늘 받고, 컴퓨터에는 token과 "알림을 보일지"를 따로 알린다. 사람에게 보이는 알림은 알림을 켠 폰에만 간다.
- background 나르기를 끄는 스위치는 두지 않는다. 지금 나르기에 켜고 끄는 스위치가 없고, 데이터는 크기 상한이, 배터리는 OS의 앱별 background 제한이 이미 다룬다. 원하는 사람이 나오면 더한다.
- 깨우는 계기는 위 단계 1의 둘이다. "받을 file(`carry/wants`)이 있을 때"는 받는 쪽이 아직 transfer를 모르면 터지지 않아 버렸다.
- 노트북이 잠에서 깨는 것은 core가 켜지는 것이 아니라 이번 계기에 들지 않는다. 필요해지면 더한다. (agent)
- Android Doze와 잦은 보이지 않는 push의 우선순위 낮춤은 실제 폰에서 본다. iOS는 범위 밖이다(push가 Android만이다).

## 같이 본 결함

- 보낸 쪽 transfer가 Hub가 꺼진 뒤에도 `held_at_hub`와 그 Hub를 계속 보인다. `processAcksAndGc`가 상태를 `held_at_hub` 쪽으로만 고치고 내리지 않는다(`packages/core/folder/transfers.ts`).
- 사람의 폴더(`folder.shared`)가 다른 컴퓨터와 sync되지 않는 local 폴더여도 custodian으로 세어 "5/5"로 보인다. 그 폴더에 다른 기계의 하위 폴더가 한 번도 생기지 않았는지 볼 수 있다.
- 보낸 theme은 받는 컴퓨터의 inbox에 떨어지고 `themes/`에 가지 않는다. 이슈 `sent-theme-lands-in-inbox`.
