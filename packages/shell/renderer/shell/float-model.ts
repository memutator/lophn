// 창의 float(workspace를 넘어 떠 있는 탭 패널)의 model. float은 desk의 자리가 아니라 창 하나에 하나인 묶음이고, 탭마다 그 탭이
// 나온 workspace를 따로 지닌다(`global-floats/store.ts`). 모든 함수는 순수하고 새 값을 돌려준다. 바꿀 수 없으면 같은 참조를 돌려준다.
//
// 불변 조건: key는 한 번만 나온다. 배열 순서가 위아래 순서다(마지막이 맨 위). 고정한 패널은 늘 뒤쪽(위)에 모인다. 같은 `stack` 값의
// float들은 패널 하나를 같이 쓴다: 둘 이상일 때만 있고, 붙어 있으며(온 순서), 보이는 구성원(`behind`가 아님)이 하나이고,
// rect·minimized·pinned가 같다. 모든 변경은 끝에 `settleFloats`를 거친다.
import {
  clampFloatRect,
  type FloatArea,
  type FloatRect,
  type TabItem,
} from "../workspace/model.ts";

/** main/workspace/global-floats.ts의 상한과 같다. */
export const FLOATS_MAX = 20;

export interface FloatTab {
  readonly tab: TabItem;
  /** minimized여도 접기 전 rect를 지닌다. */
  readonly rect: FloatRect;
  readonly minimized: boolean;
  /** 고정(always on top). 고정한 패널은 늘 고정 안 한 패널 위에 있고, 다른 곳을 눌러도 접히지 않는다. */
  readonly pinned: boolean;
  /** 같은 값의 float들이 패널 하나를 같이 쓴다(float stack). 패널은 `behind`가 아닌 하나를 그리고 bar의 탭 줄로 고른다. */
  readonly stack?: string;
  /** stack에서 지금 보이지 않는 구성원. 접힌 float처럼 mount하지 않는다. */
  readonly behind?: boolean;
}

/** 창의 float 묶음. */
export interface FloatSet {
  readonly floats: readonly FloatTab[];
}

export const EMPTY_FLOATS: FloatSet = { floats: [] };

/**
 * floats의 stack 불변 조건을 맞춘다. 구성원이 하나뿐인 stack은 풀고, stack마다 보이는 구성원을 하나 두고(없으면 마지막),
 * 구성원을 맨 위 구성원 자리에 온 순서로 붙이고, 보이는 구성원의 rect·minimized·pinned를 나머지에 맞춘다.
 */
export function settleFloats(floats: readonly FloatTab[]): readonly FloatTab[] {
  const members = new Map<string, FloatTab[]>();
  for (const item of floats) {
    if (item.stack === undefined) continue;
    members.set(item.stack, [...(members.get(item.stack) ?? []), item]);
  }
  if (members.size === 0 && !floats.some((item) => item.behind !== undefined))
    return floats;
  const fronts = new Map<string, FloatTab>();
  for (const [id, list] of members) {
    fronts.set(
      id,
      list.findLast((item) => item.behind !== true) ?? list.at(-1)!,
    );
  }
  const lastAt = new Map<string, number>();
  floats.forEach((item, at) => {
    if (item.stack !== undefined) lastAt.set(item.stack, at);
  });
  const out: FloatTab[] = [];
  floats.forEach((item, at) => {
    const id = item.stack;
    if (id === undefined) {
      out.push(item.behind === undefined ? item : plainFloat(item));
      return;
    }
    if (lastAt.get(id) !== at) return;
    const list = members.get(id)!;
    if (list.length === 1) {
      out.push(plainFloat(list[0]!));
      return;
    }
    const front = fronts.get(id)!;
    for (const one of list) {
      const behind = one !== front;
      const same =
        one.rect === front.rect &&
        one.minimized === front.minimized &&
        one.pinned === front.pinned &&
        (one.behind === true) === behind;
      out.push(
        same
          ? one
          : {
              tab: one.tab,
              rect: front.rect,
              minimized: front.minimized,
              pinned: front.pinned,
              stack: id,
              ...(behind ? { behind: true } : {}),
            },
      );
    }
  });
  return out.length === floats.length &&
    out.every((item, at) => item === floats[at])
    ? floats
    : out;
}

function plainFloat(item: FloatTab): FloatTab {
  return {
    tab: item.tab,
    rect: item.rect,
    minimized: item.minimized,
    pinned: item.pinned,
  };
}

// 배열 순서가 위아래 순서라 고정한 패널을 뒤로 모은다. 같은 쪽 안의 순서는 지킨다.
function stacked(floats: readonly FloatTab[]): FloatTab[] {
  return [
    ...floats.filter((item) => !item.pinned),
    ...floats.filter((item) => item.pinned),
  ];
}

/** 파일에서 읽은 배치에 창 메모리에만 있는 탭을 원래 이웃 앞에 끼운다. 섞인 stack은 그 뒤에 맞춘다. */
export function mergeSavedFloats(
  saved: readonly FloatTab[],
  current: readonly FloatTab[],
  windowOnly: (tab: TabItem) => boolean,
): readonly FloatTab[] {
  const merged = [...saved];
  let before = merged.length;
  for (const item of current.toReversed()) {
    const at = merged.findIndex((one) => one.tab.key === item.tab.key);
    if (at >= 0) before = at;
    else if (windowOnly(item.tab)) merged.splice(before, 0, item);
  }
  return stacked(settleFloats(merged));
}

function withFloats<S extends FloatSet>(
  set: S,
  floats: readonly FloatTab[],
): S {
  const next = settleFloats(stacked(floats));
  return next.length === set.floats.length &&
    next.every((item, at) => item === set.floats[at])
    ? set
    : { ...set, floats: next };
}

/** key의 float이 든 stack의 구성원(온 순서). stack이 아니면 그 float 하나다. */
export function floatStackOf(set: FloatSet, key: string): readonly FloatTab[] {
  const item = set.floats.find((float) => float.tab.key === key);
  if (item === undefined) return [];
  return item.stack === undefined
    ? [item]
    : set.floats.filter((float) => float.stack === item.stack);
}

/** key의 float이 든 패널에 보이는 float. */
export function shownOf(set: FloatSet, key: string): FloatTab | undefined {
  const members = floatStackOf(set, key);
  return members.find((float) => float.behind !== true) ?? members.at(-1);
}

/**
 * 새 tab을 떠 있는 패널로 연다. minimized면 접힌 채로 연다. 이미 있거나 상한이면 그대로다.
 * 기본값은 `pinned: true`라 편집기·채팅을 눌러도 저절로 접히지 않고, 일시적인 agent glance만 `pinned: false`로 연다.
 * `stack`은 주인 session id다. 그 session의 float(그 값의 stack이거나 stack 없이 그 session이 주인인 float)이 있으면 그 패널에
 * 탭으로 더한다(agent가 일하며 연 탭이 한 패널에 모인다). 패널의 rect·고정은 그대로다. 패널이 펴져 있으면 사람이 보는 탭을
 * 바꾸지 않고 뒤에 둔다(`minimized`가 false면 펴고 앞 탭으로 보인다). 접혀 있으면 새 탭이 보이는 탭이다.
 */
export function openFloatTab<S extends FloatSet>(
  set: S,
  tab: TabItem,
  rect: FloatRect,
  minimized = false,
  stack?: string,
  pinned = true,
): S {
  if (
    set.floats.some((float) => float.tab.key === tab.key) ||
    set.floats.length >= FLOATS_MAX
  ) {
    return set;
  }
  const mates =
    stack === undefined
      ? []
      : set.floats.filter(
          (float) =>
            float.stack === stack ||
            (float.stack === undefined && float.tab.owner === stack),
        );
  if (mates.length === 0) {
    return withFloats(set, [...set.floats, { tab, rect, minimized, pinned }]);
  }
  const head = mates.find((float) => float.behind !== true) ?? mates.at(-1)!;
  const watched = !head.minimized;
  const front = !minimized || !watched;
  const floats = set.floats.map((float) =>
    mates.includes(float)
      ? {
          ...float,
          stack,
          ...(front ? { behind: true } : {}),
          ...(minimized ? {} : { minimized: false }),
        }
      : float,
  );
  const last = floats.findLastIndex((float) => float.stack === stack);
  const item: FloatTab = {
    tab,
    rect: head.rect,
    minimized: minimized && head.minimized,
    pinned: head.pinned,
    stack,
    ...(front ? {} : { behind: true }),
  };
  return withFloats(set, [
    ...floats.slice(0, last + 1),
    item,
    ...floats.slice(last + 1),
  ]);
}

/**
 * tab을 떠 있는 패널(`target` float이 든 패널)에 넣는다. `before`를 주면 그 탭 앞(null이면 끝)이고 없으면 끝이다. 넣은 탭이 보이는
 * 탭이고 패널은 펴져 맨 위로 온다. 패널이 탭 하나였으면 stack이 된다(값은 그 패널 탭의 주인 session, 없으면 그 탭의 key). 다른 패널의
 * float이면 거기서 빠져 온다. 이미 그 패널의 탭이면 `before`가 있을 때만 그 자리로 순서를 바꾸고 보이는 탭은 그대로다. 상한이면 그대로다.
 */
export function joinFloat<S extends FloatSet>(
  set: S,
  tab: TabItem,
  target: string,
  before?: string | null,
): S {
  const members = floatStackOf(set, target);
  if (members.length === 0) return set;
  const placed = <T extends { readonly tab: TabItem }>(
    list: readonly T[],
    item: T,
  ): T[] => {
    const rest = list.filter((one) => one.tab.key !== item.tab.key);
    const at =
      before === undefined || before === null
        ? -1
        : rest.findIndex((one) => one.tab.key === before);
    return at < 0
      ? [...rest, item]
      : [...rest.slice(0, at), item, ...rest.slice(at)];
  };
  const own = members.find((float) => float.tab.key === tab.key);
  if (own !== undefined) {
    if (before === undefined) return set;
    const order = placed(members, own);
    if (order.every((float, at) => float === members[at])) return set;
    return withFloats(set, [
      ...set.floats.filter((float) => !members.includes(float)),
      ...order.map((float) =>
        float.minimized ? { ...float, minimized: false } : float,
      ),
    ]);
  }
  const already = set.floats.some((float) => float.tab.key === tab.key);
  if (!already && set.floats.length >= FLOATS_MAX) return set;
  const left = already ? closeFloat(set, tab.key) : set;
  const mates = floatStackOf(left, target);
  const head = mates.find((float) => float.behind !== true) ?? mates.at(-1)!;
  const id = head.stack ?? head.tab.owner ?? head.tab.key;
  const item: FloatTab = {
    tab: { ...tab, preview: false },
    rect: head.rect,
    minimized: false,
    pinned: true,
    stack: id,
  };
  return withFloats(left, [
    ...left.floats.filter((float) => !mates.includes(float)),
    ...placed(
      mates.map(
        (float): FloatTab => ({
          ...float,
          stack: id,
          behind: true,
          minimized: false,
          pinned: true,
        }),
      ),
      item,
    ),
  ]);
}

const FLOAT_SHARE = 0.6;

/** 떠 있는 패널의 처음 자리. size를 주면 그 크기, 없으면 area의 60%이고 area 가운데에 둔다. */
export function newFloatRect(area: FloatArea, size?: FloatArea): FloatRect {
  const { width, height } = clampFloatRect(
    {
      x: 0,
      y: 0,
      width: size?.width ?? area.width * FLOAT_SHARE,
      height: size?.height ?? area.height * FLOAT_SHARE,
    },
    area,
  );
  return clampFloatRect(
    {
      x: Math.round((area.width - width) / 2),
      y: Math.round((area.height - height) / 2),
      width,
      height,
    },
    area,
  );
}

// stack이면 그 패널의 구성원 모두를 바꾼다(rect·접힘·고정은 패널 하나의 값이다).
function changeFloat<S extends FloatSet>(
  set: S,
  key: string,
  change: (item: FloatTab) => FloatTab,
): S {
  const members = floatStackOf(set, key);
  if (members.length === 0) return set;
  const changed = set.floats.map((float) =>
    members.includes(float) ? change(float) : float,
  );
  if (changed.every((float, at) => float === set.floats[at])) return set;
  return withFloats(set, changed);
}

export function minimizeFloat<S extends FloatSet>(set: S, key: string): S {
  return changeFloat(set, key, (item) =>
    item.minimized ? item : { ...item, minimized: true },
  );
}

/** 접힘을 풀고 맨 위로 올린다. stack의 구성원이면 그 탭을 패널의 보이는 탭으로 한다. 고정 안 한 패널은 고정한 패널 바로 아래까지다. */
export function restoreFloat<S extends FloatSet>(set: S, key: string): S {
  const members = floatStackOf(set, key);
  if (members.length === 0) return set;
  const raised = members.map((float) => {
    const behind = float.tab.key !== key;
    return !float.minimized && (float.behind === true) === behind
      ? float
      : {
          ...float,
          minimized: false,
          ...(float.stack === undefined ? {} : { behind }),
        };
  });
  return withFloats(set, [
    ...set.floats.filter((float) => !members.includes(float)),
    ...raised,
  ]);
}

/** 펴져 보이면 접고, 아니면(접혔거나 stack 뒤) 펴서 보인다. chip이 누른다. */
export function toggleFloat<S extends FloatSet>(set: S, key: string): S {
  const item = set.floats.find((float) => float.tab.key === key);
  if (item === undefined) return set;
  return !item.minimized && item.behind !== true
    ? minimizeFloat(set, key)
    : restoreFloat(set, key);
}

/** 고정을 켜고 끈다. 켜면 고정한 패널 맨 위로 간다. */
export function pinFloat<S extends FloatSet>(
  set: S,
  key: string,
  pinned: boolean,
): S {
  const members = floatStackOf(set, key);
  if (members.length === 0 || members[0]!.pinned === pinned) return set;
  return withFloats(set, [
    ...set.floats.filter((float) => !members.includes(float)),
    ...members.map((float) => ({ ...float, pinned })),
  ]);
}

/** 고정 안 한 펴진 패널을 모두 접는다(`keep`이 든 패널은 남긴다). 패널 밖을 눌렀을 때다. */
export function minimizeLooseFloats<S extends FloatSet>(
  set: S,
  keep?: string,
): S {
  const kept =
    keep === undefined
      ? []
      : floatStackOf(set, keep).map((float) => float.tab.key);
  if (
    !set.floats.some(
      (item) => !item.pinned && !item.minimized && !kept.includes(item.tab.key),
    )
  ) {
    return set;
  }
  return withFloats(
    set,
    set.floats.map((item) =>
      item.pinned || item.minimized || kept.includes(item.tab.key)
        ? item
        : { ...item, minimized: true },
    ),
  );
}

export function setFloatRect<S extends FloatSet>(
  set: S,
  key: string,
  rect: FloatRect,
): S {
  return changeFloat(set, key, (item) => ({ ...item, rect }));
}

/** float 하나를 뺀다. stack의 보이는 탭이면 그 이웃(뒤, 없으면 앞)이 보인다. */
export function closeFloat<S extends FloatSet>(set: S, key: string): S {
  const at = set.floats.findIndex((item) => item.tab.key === key);
  if (at < 0) return set;
  const item = set.floats[at]!;
  const floats = set.floats.filter((float) => float !== item);
  if (item.stack === undefined || item.behind === true) {
    return withFloats(set, floats);
  }
  const heir =
    floats.slice(at).find((float) => float.stack === item.stack) ??
    floats.slice(0, at).findLast((float) => float.stack === item.stack);
  return withFloats(
    set,
    floats.map((float) =>
      float === heir ? { ...float, behind: false } : float,
    ),
  );
}

/** key의 탭 값을 바꾼다. */
export function patchFloatTab<S extends FloatSet>(
  set: S,
  key: string,
  patch: (tab: TabItem) => TabItem,
): S {
  const at = set.floats.findIndex((item) => item.tab.key === key);
  if (at < 0) return set;
  return {
    ...set,
    floats: set.floats.map((item, index) =>
      index === at ? { ...item, tab: patch(item.tab) } : item,
    ),
  };
}
