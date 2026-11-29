// `harness` 기여가 주고받는 메시지(adapter 메시지: ACP session, runtime)다. 이름은 `harness.<동작>`이다.
// `plugin-harness-registry`가 이 file 하나만 고쳐 아래 두 목록을 채운다. `backend.ts`의 두 방향 union이 이 목록을 펼쳐 싣는다.
// 이 판은 빈 목록이다.
export const HARNESS_CORE_TO_BACKEND = [] as const;
export const HARNESS_BACKEND_TO_CORE = [] as const;
