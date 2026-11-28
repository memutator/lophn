// Source Control 패널의 창 하나 상태. 오른쪽 sidebar를 닫거나 다른 panel로 가도 체크아웃마다 커밋 초안·보기 모양·접힘이 남는다.
// workspace-window가 창마다 하나 만든다(전역 mutable 상태를 두지 않는다).
import type { CheckoutRef } from "../worktrees/source.ts";

export type ChangesView = "flat" | "tree";

export type SectionKey =
  | "conflicts"
  | "staged"
  | "changes"
  | "untracked"
  | "commits";

export interface CheckoutPrefs {
  readonly draft: string;
  readonly view: ChangesView;
  readonly folded: ReadonlySet<SectionKey>;
  /** tree 보기에서 접은 디렉터리(체크아웃 기준 상대 경로, 묶음마다 앞에 `<section>:`). */
  readonly closedDirs: ReadonlySet<string>;
}

const DEFAULT_PREFS: CheckoutPrefs = {
  draft: "",
  view: "flat",
  // Commits는 펼칠 때 읽는다(spec 5.1.5 기본 접힘). Untracked는 build 산출물 같은 큰 폴더가 file 하나씩 서므로
  // 접어 두고 수만 보인다.
  folded: new Set<SectionKey>(["commits", "untracked"]),
  closedDirs: new Set(),
};

export interface SourceControlStore {
  prefs(key: string): CheckoutPrefs;
  update(key: string, patch: Partial<CheckoutPrefs>): void;
  /**
   * 활성 탭이 가리키는 것 대신 보이라고 한 체크아웃("Show in Source Control", 브랜치 팝오버의 건너가기, 머리 줄 꼬리표의 닫기).
   * null이면 활성 탭을 따라간다.
   */
  held(): CheckoutRef | null;
  hold(checkout: CheckoutRef | null): void;
  /** 활성 탭의 체크아웃(key)을 알린다. 바뀌면 `held`를 버려 패널이 다시 활성 탭을 따라간다. */
  follow(active: string): void;
  subscribe(listener: () => void): () => void;
  /** useSyncExternalStore가 바뀜을 아는 값. 바꿀 때마다 오른다. */
  version(): number;
}

export function createSourceControlStore(): SourceControlStore {
  const prefs = new Map<string, CheckoutPrefs>();
  const listeners = new Set<() => void>();
  let held: CheckoutRef | null = null;
  let active = "";
  let version = 0;
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };
  return {
    prefs: (key) => prefs.get(key) ?? DEFAULT_PREFS,
    update(key, patch) {
      prefs.set(key, { ...(prefs.get(key) ?? DEFAULT_PREFS), ...patch });
      changed();
    },
    held: () => held,
    hold(checkout) {
      held = checkout;
      changed();
    },
    follow(next) {
      if (next === active) return;
      active = next;
      if (held === null) return;
      held = null;
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    version: () => version,
  };
}
