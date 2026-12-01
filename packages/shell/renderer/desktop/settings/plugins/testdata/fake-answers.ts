// Settings › Plugins의 가짜 core 답. 같은 plugin 여섯이 상태마다 하나씩이다(켜짐, 넘어져 내장으로 돌아감, 꺼짐, 믿지 않음,
// 내용이 바뀜, 검사에 걸림). 켜고 끔, 믿음, 설정 쓰기는 이 저장소를 바꾸고 StateChanged를 낸다.
import { settingsUpdate } from "../../../../../../protocol/config/file.ts";
import type { Contribution } from "../../../../../../protocol/plugins/declaration.ts";
import {
  type PluginEntry,
  pluginsDelete,
  pluginsList,
  pluginsSetEnabled,
  pluginsTrust,
  pluginsUntrust,
} from "../../../../../../protocol/plugins/routes.ts";
import {
  effectiveSettings,
  PLUGIN_SETTINGS_KEY,
} from "../../../../../../protocol/plugins/settings.ts";
import {
  type FakeAnswer,
  fakeAnswer,
} from "../../../connection/events/fake-source.ts";
import type { FakeCore } from "../../testdata/fake-core.ts";

const hash = (digit: string) => digit.repeat(64);
const AT = "2026-11-29T09:00:00.000Z";

const REVIEW_SETTINGS: Contribution[] = [
  {
    kind: "setting",
    id: "reviewer",
    title: "Reviewer name",
    description: "Shown on the notes you write.",
    type: "text",
    default: "Me",
  },
  {
    kind: "setting",
    id: "max-notes",
    title: "Notes per session",
    type: "number",
    default: 20,
    min: 1,
    max: 100,
  },
  {
    kind: "setting",
    id: "show-resolved",
    title: "Show resolved notes",
    description: "Keep notes you marked done in the list.",
    type: "boolean",
    default: false,
  },
  {
    kind: "setting",
    id: "sort",
    title: "Sort notes by",
    type: "choice",
    default: "newest",
    choices: [
      { value: "newest", title: "Newest first" },
      { value: "oldest", title: "Oldest first" },
      { value: "file", title: "File" },
    ],
  },
];

interface Seed {
  readonly entry: Omit<PluginEntry, "settings">;
  /** 켜져 있을 때의 상태. 꺼 두면 off가 되고 다시 켜면 이 상태로 돌아온다. */
  readonly rest: PluginEntry["state"];
}

function seed(
  id: string,
  name: string,
  description: string,
  over: Partial<Omit<PluginEntry, "settings">>,
): Seed {
  const entry: Omit<PluginEntry, "settings"> = {
    id,
    owner: { kind: "machine" },
    name,
    description,
    contract: "1",
    enabled: true,
    state: "on",
    sha256: hash("a"),
    trusted_sha256: hash("a"),
    ui: null,
    contributes: [],
    problem: null,
    ...over,
  };
  return { entry, rest: entry.state === "off" ? "on" : entry.state };
}

const SEEDS: Seed[] = [
  seed("review-notes", "Review notes", "Margin notes on files you review.", {
    contributes: REVIEW_SETTINGS,
  }),
  seed(
    "deploy-badge",
    "Deploy badge",
    "Shows the last deploy in the session header.",
    {
      problem: {
        kind: "plugin",
        code: "render_threw",
        message: "The badge threw while drawing: deploys is undefined.",
        at: AT,
      },
    },
  ),
  seed("time-tracker", "Time tracker", "Counts time per project.", {
    enabled: false,
    state: "off",
    sha256: hash("b"),
    trusted_sha256: hash("b"),
  }),
  seed("quick-open", "Quick open", "Jump to a file from anywhere.", {
    state: "untrusted",
    sha256: hash("c"),
    trusted_sha256: null,
  }),
  seed("standup-digest", "Standup digest", "Summarizes yesterday's work.", {
    state: "changed",
    sha256: hash("e"),
    trusted_sha256: hash("d"),
  }),
  seed(
    "broken-sample",
    "Broken sample",
    "A plugin whose declaration is wrong.",
    {
      state: "invalid",
      sha256: null,
      trusted_sha256: null,
      problem: {
        kind: "contract",
        code: "declaration_invalid",
        message: "plugin.json: contributes[0].kind is not a known kind.",
        at: AT,
      },
    },
  ),
  seed("app_01h455vb4pex5v6nkc6gd5fd01", "Orders", "Track grocery orders.", {
    owner: {
      kind: "app",
      app: "app_01h455vb4pex5v6nkc6gd5fd01",
      release: "rel_01h455vb4pex5v6nkc6gd5fd01",
    },
    contract: null,
    sha256: null,
    trusted_sha256: null,
    contributes: [
      { kind: "tray", id: "orders", title: "Orders", app_screen: {} },
    ],
  }),
];

/** `plugins/*`와 `plugins.settings.<id>` 쓰기에 답하는 가짜 답. 가짜 core의 answers 뒤에 더한다. */
export function fakePluginAnswers(core: FakeCore): FakeAnswer[] {
  const plugins = SEEDS.map((one) => ({ ...one, entry: { ...one.entry } }));
  const stored = new Map<string, Record<string, string | number | boolean>>();

  const publish = () => {
    core.folder(PLUGIN_SETTINGS_KEY, {
      entries: [...stored.entries()].map(([id, value]) => ({ id, value })),
      unreadable: [],
    });
    core.changed("plugins", "settings");
  };
  publish();

  const find = (id: string) =>
    plugins.find(
      (one) => one.entry.owner.kind === "machine" && one.entry.id === id,
    );
  const view = (one: Seed): PluginEntry => ({
    ...one.entry,
    settings: effectiveSettings(
      one.entry.contributes as Contribution[],
      stored.get(one.entry.id) ?? {},
    ),
  });

  return [
    fakeAnswer(pluginsList, () => ({ plugins: plugins.map(view) })),
    fakeAnswer(pluginsSetEnabled, ({ plugin, enabled }) => {
      for (const one of plugins) {
        if (
          one.entry.owner.kind !== "machine" ||
          (plugin !== "*" && one.entry.id !== plugin)
        )
          continue;
        one.entry.enabled = enabled;
        one.entry.state = enabled ? one.rest : "off";
      }
      publish();
      return {
        plugins: plugins
          .filter((one) => !one.entry.enabled)
          .map((one) => one.entry.id),
      };
    }),
    fakeAnswer(pluginsTrust, ({ plugin, sha256 }) => {
      const one = find(plugin);
      if (one !== undefined) {
        one.entry.trusted_sha256 = sha256;
        one.rest = "on";
        if (one.entry.enabled) one.entry.state = "on";
      }
      publish();
      return { trusted: true as const };
    }),
    fakeAnswer(pluginsUntrust, ({ plugin }) => {
      const one = find(plugin);
      if (one !== undefined) {
        one.entry.trusted_sha256 = null;
        one.rest = "untrusted";
        if (one.entry.enabled) one.entry.state = "untrusted";
      }
      publish();
      return { trusted: false as const };
    }),
    fakeAnswer(pluginsDelete, ({ plugin }) => {
      const index = plugins.findIndex(
        (one) => one.entry.owner.kind === "machine" && one.entry.id === plugin,
      );
      if (index !== -1) plugins.splice(index, 1);
      publish();
      return { deleted: true as const };
    }),
    fakeAnswer(settingsUpdate, ({ changes }) => {
      for (const change of changes) {
        const id = change.key.slice(PLUGIN_SETTINGS_KEY.length + 1);
        if (change.action === "set") {
          stored.set(
            id,
            change.value as Record<string, string | number | boolean>,
          );
        } else {
          stored.delete(id);
        }
      }
      publish();
      return {
        changed: changes.map((change) => change.key),
        rejected: [],
        notes: [],
      };
    }),
  ];
}
