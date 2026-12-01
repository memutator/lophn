// 창 하나의 command registry와 keybinding service를 만들고 작업대 단축키 표를 묶는다. entry가 창마다
// 하나 만들고 Desktop이 document에 건다. React 밖에서도 같은 값을 쓴다.
// 기여한 command(project command, 앱 key, plugin command)의 목록은 slot `shell.command`의 등록이다. 표의 내장 command는
// registry로 옮기지 않는다(main이 먼저 받는 키를 같은 표로 정한다).
import { t } from "@lophn/i18n";

import {
  type Contribution,
  SLOTS,
  type SlotOwner,
  type SlotRegistration,
} from "../../../protocol/plugins/mod.ts";
import {
  type Binding,
  type Chord,
  HARNESS_KEYBINDINGS,
  KEYBINDINGS,
  type KeyOverrides,
  type KeyPlatform,
  parseBindingId,
  parseChord,
  type Stroke,
  sameStroke,
  shellOwns,
  tableBinding,
} from "../../../protocol/shell/keybindings.ts";
import { runPluginFunction } from "../plugins/call.ts";
import type {
  AppConverter,
  AppConverterContext,
  AppRender,
  ConverterContext,
  PluginRender,
} from "../plugins/converters.ts";
import { appRegistration, type SlotRegistry } from "../plugins/registry.ts";
import {
  createKeybindingService,
  type KeybindingInput,
  type KeybindingService,
} from "./keybinding-service.ts";
import {
  type CommandRegistry,
  createCommandRegistry,
  type Disposable,
} from "./registry.ts";

/** command가 보이는 자리. `window`는 창의 key·팔레트, `session_row`는 왼쪽 sidebar session 줄의 menu다. */
export type CommandPlace = "window" | "session_row";

/** extension·앱·plugin이 낸 command 하나. Settings › Keyboard가 이 metadata로 동적 id의 줄을 만든다. */
export interface ContributedCommand {
  readonly id: string;
  /** Settings에 보이는 이름. manifest·선언에서 온 평문이라 i18n key가 아니다. */
  readonly title: string;
  /** 기본 key. 사람이 바꾸지 않았을 때 이 chord가 듣는다. */
  readonly other: readonly string[];
  readonly mac: readonly string[];
  /** 듣는 key context. 없으면 어디서나 듣는다. */
  readonly context?: string;
  /** 어디서 왔는가(예: `Extension: harness-gui`). Settings 줄의 설명이 된다. */
  readonly source: string;
  /** 보이는 자리. 없으면 `["window"]`다. */
  readonly where?: readonly CommandPlace[];
  readonly appPage?: true;
}

/**
 * 이미 있는 command(표의 내장 id)에 거는 key. Settings › Keyboard의 그 command 줄에 context 이름과 함께 보이고
 * 줄 이름은 바꾸지 않는다(harness keymap처럼 extension이 데이터로 낸다). 사람이 그 command의 key를 바꾸면 이 key는
 * 모든 context에서 쓰지 않는다.
 */
export interface KeymapEntry {
  readonly command: string;
  /** 듣는 key context. 없으면 어디서나 듣는다. */
  readonly context?: string;
  /** Linux·Windows의 chord. */
  readonly other: readonly string[];
  /** macOS의 chord. */
  readonly mac: readonly string[];
}

export interface WindowCommands {
  readonly registry: CommandRegistry;
  readonly keybindings: KeybindingService;
  readonly platform: KeyPlatform;
  /** 사람이 바꾼 키(이 기기 platform). 팔레트 hint와 Settings › Keyboard가 읽는다. */
  overrides(): KeyOverrides;
  /** 사람이 바꾼 키를 창의 기본 바인딩에 덮고 main에도 알린다. 듣는 쪽(subscribe)도 부른다. */
  setOverrides(overrides: KeyOverrides): void;
  /** 사람이 바꾼 키, 기여한 command, keymap이 바뀌면 listener를 부른다. 키 이름을 그리는 화면이 다시 그리게. */
  subscribe(listener: () => void): () => void;
  /** 지금 기여된 command들. 목록은 바뀔 때마다 새 배열이다. */
  contributions(): readonly ContributedCommand[];
  /** 그 자리에 보이는 command. session 줄 menu는 `session_row`로 읽고 `execute(id, {session})`으로 부른다. */
  contributionsAt(where: CommandPlace): readonly ContributedCommand[];
  /**
   * command 하나를 slot `shell.command`에 기여한다. 기본 key를 registered layer에 묶고 metadata를 남긴다. 반환한 Disposable을
   * 풀면 둘 다 사라진다(extension을 끄거나 앱을 지운 것). owner는 기본이 내장이고 앱이 낸 것은 앱이다.
   */
  contribute(command: ContributedCommand, owner?: SlotOwner): Disposable;
  /** 내장 command에 key를 건다. 반환한 Disposable을 풀면 사라진다. */
  bind(entry: KeymapEntry): Disposable;
  /** 지금 건 keymap. 목록은 바뀔 때마다 새 배열이다. */
  keymap(): readonly KeymapEntry[];
  /**
   * 마지막으로 focus를 받은 화면의 동작. registry는 id마다 마지막 주인만 부르므로 여러 탭이 있는 화면
   * (터미널·browser)은 자기 command를 여기 걸고 창 하나의 command가 부른다.
   */
  readonly focus: {
    /** `when`이 거짓이면 이 화면의 동작은 없는 것과 같다(고른 칸이 지금 그 일을 못 할 때). */
    set(command: string, run: () => void, when?: () => boolean): Disposable;
    has(command: string): boolean;
    run(command: string): boolean;
  };
}

/** 기여된 command가 지금 듣는 chord들: 사람이 바꾼 키가 있으면 그것이고 없으면 기여의 기본 key다. */
export function contributedChords(
  command: ContributedCommand,
  platform: KeyPlatform,
  overrides: KeyOverrides,
): readonly string[] {
  return overrides[command.id] ?? command[platform];
}

/** Settings에서 새 키를 받는 칸. 그 안의 키는 command로 보내지 않는다. */
export const KEY_CAPTURE_ATTRIBUTE = "data-key-capture";

/** focus를 받은 화면이 자기 동작을 거는 command. 창 하나에 하나뿐인 handler가 부른다. */
const FOCUSED_COMMANDS = [
  "terminal.copy",
  "terminal.paste",
  "browser.bookmark",
  "agent.send",
  "agent.newline",
  "agent.interrupt",
  "agent.model-picker",
  "agent.find",
  "agent.jump-previous",
  "agent.jump-next",
  "agent.scroll-page-up",
  "agent.scroll-page-down",
  "agent.scroll-top",
  "agent.scroll-bottom",
  "agent.cycle-mode",
  "agent.send-now",
  "agent.steer-queued",
  "agent.queue",
  "agent.rewind",
  "agent.clear-input",
  "agent.history-previous",
  "agent.history-next",
  "agent.history-search",
  "agent.background",
  "agent.toggle-details",
  "source-control.commit",
  "diff.next-change",
  "diff.prev-change",
] as const;

/**
 * 입력 칸·카드·찾기 줄처럼 Esc·Tab·화살표가 그 자리의 뜻인 곳. 여기 focus가 있으면 창의 key(안쪽 context가 owns한 것)가
 * 이 key를 가져가지 않는다. Enter는 뺀다. 입력 칸의 Enter는 `agent.send`가 받는다.
 */
const PLAIN_KEYS_HERE = [
  "Escape",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
];

/** modifier 없이 누른 key 하나가 `keys`에 드는가. */
function plainKey(keys: readonly string[]) {
  return (chord: Chord): boolean => {
    const stroke = chord.strokes[0];
    return (
      stroke !== undefined &&
      !stroke.ctrl &&
      !stroke.alt &&
      !stroke.meta &&
      !stroke.shift &&
      keys.includes(stroke.code)
    );
  };
}

function closest(target: unknown, selector: string): boolean {
  return (
    typeof Element !== "undefined" &&
    target instanceof Element &&
    target.closest(selector) !== null
  );
}

/** keydown target에서 위로 올라가며 만난 `data-key-context` 이름. 안쪽부터이고 마지막은 `global`이다. */
function keyContexts(target: unknown): readonly string[] {
  if (typeof Element === "undefined" || !(target instanceof Element)) {
    return ["global"];
  }
  const names: string[] = [];
  let node: Element | null = target;
  while (node !== null) {
    const name = node.getAttribute("data-key-context");
    if (name !== null && name !== "") names.push(name);
    node = node.parentElement;
  }
  names.push("global");
  return names;
}

function toInput(binding: Binding): KeybindingInput {
  return {
    command: binding.command,
    ...(binding.arg === undefined ? {} : { arg: binding.arg }),
    ...(binding.context === undefined ? {} : { context: binding.context }),
    other: binding.other,
    mac: binding.mac,
  };
}

/**
 * 사람이 바꾼 키. 표의 줄은 그 줄의 command·arg·context로, 기여한 command는 기여가 아는 context로,
 * `app.panel:*`은 arg로 푼다. 지금 없는 동적 id도 그대로 듣게 둔다(그 command가 없으면 키만 지나간다).
 */
function userBindings(
  platform: KeyPlatform,
  overrides: KeyOverrides,
  contributions: readonly ContributedCommand[],
): readonly KeybindingInput[] {
  const contexts = new Map(
    contributions.map((command) => [command.id, command.context] as const),
  );
  return Object.entries(overrides).flatMap(
    ([id, chords]): KeybindingInput[] => {
      const parsed = parseBindingId(id);
      if (parsed === null) return [];
      const context = tableBinding(id)?.context ?? contexts.get(id);
      return [
        {
          command: parsed.command,
          ...(parsed.arg === undefined ? {} : { arg: parsed.arg }),
          ...(context === undefined ? {} : { context }),
          other: platform === "other" ? chords : [],
          mac: platform === "mac" ? chords : [],
        },
      ];
    },
  );
}

/** plugin의 `command` 기여가 등록으로 오를 때의 key이자 command id다. */
const pluginCommandId = (plugin: string, id: string) =>
  `plugin.${plugin}.${id}`;

/** 기계가 가진 plugin의 `command` 기여 하나가 등록 하나다. `where`가 무엇이든 하나다(자리는 `contributionsAt`이 거른다). */
export function commandConverter(
  contribution: Extract<Contribution, { kind: "command" }>,
  ctx: ConverterContext,
): SlotRegistration[] {
  return [
    {
      slot: "shell.command",
      owner: { kind: "plugin", plugin: ctx.plugin, sha256: ctx.sha256 },
      contribution: contribution.id,
      title: contribution.title,
      priority: 100,
      key: pluginCommandId(ctx.plugin, contribution.id),
      render: {
        plugin: ctx.plugin,
        name: ctx.name,
        sha256: ctx.sha256,
        contribution,
        value: ctx.exportOf(contribution.run.ui),
      } satisfies PluginRender,
    },
  ];
}

/** 앱 기여의 command id. */
export function appKeyCommand(app: string, contribution: string): string {
  return `app.${app}.${contribution}`;
}

interface AppCommandRender extends AppRender<"command"> {
  command: ContributedCommand;
  callApp: AppConverterContext["callApp"];
}

export const appCommandConverter: AppConverter<"command"> = (
  contribution,
  ctx,
) => {
  const id = appKeyCommand(ctx.app, contribution.id);
  const key = contribution.key;
  const render: AppCommandRender = {
    ...ctx,
    contribution,
    command: {
      id,
      title: contribution.title,
      other: key === undefined ? [] : [key.other],
      mac: key === undefined ? [] : [key.mac ?? key.other],
      context: contribution.context ?? `app:${ctx.app}`,
      where: contribution.where,
      source: `App: ${ctx.name}`,
      ...("app_page" in contribution.run ? { appPage: true } : {}),
    },
  };
  return [{ ...appRegistration("shell.command", render), key: id }];
};

/** 등록 하나가 낸 command의 metadata. 내장·앱은 기여한 값 그대로이고 plugin은 기여에서 만든다. */
function commandOf(registration: SlotRegistration): ContributedCommand {
  if (registration.owner.kind === "app") {
    return (registration.render as AppCommandRender).command;
  }
  if (registration.owner.kind === "builtin") {
    return registration.render as ContributedCommand;
  }
  const render = registration.render as PluginRender;
  const declared = render.contribution as Extract<
    Contribution,
    { kind: "command" }
  >;
  return {
    id: registration.key as string,
    title: declared.title,
    other: declared.key === undefined ? [] : [declared.key.other],
    mac:
      declared.key === undefined
        ? []
        : [declared.key.mac ?? declared.key.other],
    ...(declared.context === undefined ? {} : { context: declared.context }),
    where: declared.where,
    source: t("shell.label.plugin-command-source", { name: render.name }),
  };
}

export function createWindowCommands(deps: {
  platform: KeyPlatform;
  log: (message: string, error: unknown) => void;
  /** 창의 slot registry. 이 file이 `windowSlots`를 import하지 않는 것은 그것이 화면(.tsx)을 끌어와 test가 읽지 못해서다. */
  slots: SlotRegistry;
}): WindowCommands {
  const { slots } = deps;
  const registry = createCommandRegistry({ log: deps.log });
  const keybindings = createKeybindingService({
    registry,
    platform: deps.platform,
    contexts: keyContexts,
    ignores: (target) => closest(target, `[${KEY_CAPTURE_ATTRIBUTE}]`),
    // 실제 timer는 window.ts만 안다. service는 시각을 몰라도 된다.
    setTimer: (run, ms) => {
      const handle = setTimeout(run, ms);
      return () => clearTimeout(handle);
    },
  });
  // 터미널의 Linux·Windows Ctrl+글자 하나는 PTY로 간다(VS Code의 commandsToSkipShell과 같은 생각).
  keybindings.defineContext("terminal", {
    owns: (chord) => shellOwns(chord, deps.platform),
  });
  // Esc·Tab·화살표를 제 뜻으로 쓰는 칸(카드, 찾기 줄, 목록). slashMenu는 Enter도 가진다(입력 칸의 Enter는 보내기다).
  keybindings.defineContext("modal", { owns: plainKey(PLAIN_KEYS_HERE) });
  keybindings.defineContext("slashMenu", {
    owns: plainKey([...PLAIN_KEYS_HERE, "Enter"]),
  });
  // harness GUI context마다 자기 Ctrl+글자 key의 머리를 가진다. GUI 안에서 CLI key가 lophn의 탭·창 key보다 먼저 듣는다.
  const isCtrlLetter = (stroke: Stroke) =>
    stroke.ctrl && !stroke.alt && !stroke.meta && stroke.letter !== null;
  const harnessContexts = new Set(
    HARNESS_KEYBINDINGS.map((item) => item.context),
  );
  for (const name of harnessContexts) {
    const heads = HARNESS_KEYBINDINGS.filter((item) => item.context === name)
      .flatMap((item) =>
        (deps.platform === "mac" ? item.mac : item.other).map(
          (chord) => parseChord(chord).strokes[0],
        ),
      )
      .filter(
        (stroke): stroke is Stroke =>
          stroke !== undefined && isCtrlLetter(stroke),
      );
    keybindings.defineContext(name, {
      owns: (chord) => {
        const stroke = chord.strokes[0];
        return (
          stroke !== undefined && heads.some((head) => sameStroke(head, stroke))
        );
      },
    });
  }

  let current: KeyOverrides = {};
  // slot `shell.command`의 지금 등록마다 하나: 묶은 key와, plugin command면 handler.
  let live: readonly {
    readonly registration: SlotRegistration;
    readonly command: ContributedCommand;
    readonly binding: Disposable;
    readonly handler: Disposable | null;
  }[] = [];
  let snapshot: readonly ContributedCommand[] = [];
  let bound: readonly {
    readonly entry: KeymapEntry;
    readonly binding: Disposable;
  }[] = [];
  let keymapSnapshot: readonly KeymapEntry[] = [];
  const listeners = new Set<() => void>();
  const focused = new Map<
    string,
    { readonly run: () => void; readonly when?: () => boolean }
  >();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  // 표의 기본 바인딩을 모두 넣는다. 사람이 바꾼 command의 기본 바인딩은 service가 건너뛴다.
  const refresh = () => {
    keybindings.setDefaults(KEYBINDINGS.map(toInput));
    keybindings.setUser(userBindings(deps.platform, current, snapshot));
  };

  const focus = {
    set(command: string, run: () => void, when?: () => boolean) {
      const entry = { run, when };
      focused.set(command, entry);
      let disposed = false;
      return {
        dispose() {
          if (disposed) return;
          disposed = true;
          if (focused.get(command) === entry) focused.delete(command);
        },
      };
    },
    has(command: string) {
      const entry = focused.get(command);
      return entry !== undefined && (entry.when?.() ?? true);
    },
    run(command: string) {
      const entry = focused.get(command);
      if (entry === undefined) return false;
      entry.run();
      return true;
    },
  };
  // 여러 탭이 mount되어도 handler는 창 하나다. 부를 화면이 focus를 받아야 canRun이 참이 된다.
  for (const command of FOCUSED_COMMANDS) {
    registry.register(command, () => void focus.run(command), {
      when: () => focus.has(command),
    });
  }

  for (const entry of HARNESS_KEYBINDINGS) {
    const binding = keybindings.register({
      command: entry.command,
      context: entry.context,
      other: entry.other,
      mac: entry.mac,
    });
    bound = [...bound, { entry, binding }];
  }
  keymapSnapshot = bound.map((one) => one.entry);

  // 등록이 바뀔 때마다 목록과 묶은 key, plugin command의 handler를 맞춘다. 넘어진 plugin command는 등록에서 빠져 같이 풀린다.
  const sync = () => {
    const next = slots.resolve("shell.command").map((registration) => {
      const kept = live.find((one) => one.registration === registration);
      if (kept !== undefined) return kept;
      const command = commandOf(registration);
      const binding = keybindings.register({
        command: command.id,
        ...(command.context === undefined ? {} : { context: command.context }),
        other: command.other,
        mac: command.mac,
      });
      let handler: Disposable | null = null;
      if (registration.owner.kind === "plugin") {
        handler = registry.register(command.id, (arg) => {
          runPluginFunction({
            registry: slots,
            registration,
            input: arg ?? {},
            inputSchema: SLOTS["shell.command"].props,
          });
        });
      } else if (registration.owner.kind === "app") {
        const render = registration.render as AppCommandRender;
        const { run } = render.contribution;
        if ("app_command" in run) {
          handler = registry.register(command.id, (arg) => {
            const session = (arg as { session?: string } | undefined)?.session;
            void render
              .callApp(
                run.app_command,
                session === undefined ? {} : { session },
              )
              .catch((error) => deps.log(`command ${command.id} 실패`, error));
          });
        }
      }
      return { registration, command, binding, handler };
    });
    if (
      next.length === live.length &&
      next.every((one, index) => one === live[index])
    ) {
      return;
    }
    for (const one of live) {
      if (next.includes(one)) continue;
      one.binding.dispose();
      one.handler?.dispose();
    }
    live = next;
    snapshot = live.map((one) => one.command);
    // 사람이 단 키가 이 command의 context로 다시 묶이게 한다(기여가 늦게 와도).
    refresh();
    notify();
  };
  slots.subscribe(sync);

  refresh();
  sync();
  return {
    registry,
    keybindings,
    platform: deps.platform,
    focus,
    overrides: () => current,
    contributions: () => snapshot,
    contributionsAt: (where) =>
      snapshot.filter((command) =>
        (command.where ?? ["window"]).includes(where),
      ),
    contribute(command, owner = { kind: "builtin" }) {
      return slots.register({
        slot: "shell.command",
        owner,
        contribution:
          owner.kind === "builtin" ? `builtin:${command.id}` : command.id,
        priority: 0,
        key: command.id,
        title: command.title,
        render: command,
      });
    },
    bind(entry) {
      const binding = keybindings.register({
        command: entry.command,
        ...(entry.context === undefined ? {} : { context: entry.context }),
        other: entry.other,
        mac: entry.mac,
      });
      const item = { entry, binding };
      bound = [...bound, item];
      keymapSnapshot = bound.map((one) => one.entry);
      notify();
      let disposed = false;
      return {
        dispose() {
          if (disposed) return;
          disposed = true;
          binding.dispose();
          bound = bound.filter((one) => one !== item);
          keymapSnapshot = bound.map((one) => one.entry);
          notify();
        },
      };
    },
    keymap: () => keymapSnapshot,
    setOverrides(overrides) {
      current = overrides;
      refresh();
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
