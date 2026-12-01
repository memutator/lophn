// `lophn plugin list|status|trust|untrust|enable|disable|reload|failures|logs|slots`: 기계가 가진 plugin(`<data root>/plugins/<id>/`)을 보고 다룬다.
// 믿음(trust·untrust)은 사람만 준다. agent가 부르면 core가 forbidden으로 거절한다.
import { z } from "zod";
import { err, ok } from "../../base/mod.ts";
import { WORKSPACE_KINDS } from "../../protocol/lophn-agent/workspaces.ts";
import {
  pluginIdSchema,
  pluginsDelete,
  pluginsFailures,
  pluginsList,
  pluginsLogs,
  pluginsReload,
  pluginsSetEnabled,
  pluginsSlots,
  pluginsStatus,
  pluginsTrust,
  pluginsUntrust,
} from "../../protocol/plugins/mod.ts";
import { countSummary } from "./app.ts";
import { type Command, defineCommand } from "./types.ts";

const list = defineCommand({
  name: "plugin.list",
  summary: "List plugins",
  description:
    "List the plugins in the data root's plugins folder with their state: on (loaded), off (turned off), untrusted (the person has not approved it yet), changed (files changed after the approval) or invalid (see its problem).",
  input: z.strictObject({}),
  effect: "read",
  routes: [pluginsList],
  workspaces: WORKSPACE_KINDS,
  run: async (_input, ctx) => {
    const listed = await ctx.core.read(pluginsList, {});
    if (!listed.ok) return listed;
    return ok({
      summary: countSummary("plugins", listed.value.plugins.length, false),
      content: listed.value,
      arrayKeys: ["plugins"],
    });
  },
});

const status = defineCommand({
  name: "plugin.status",
  summary: "Read one plugin's state",
  description:
    "Read one plugin: state, hashes, what it contributes and whether each contribution works (on, fallback, off), the backend process state, its problem line and its recent failures.",
  input: z.strictObject({ plugin: pluginIdSchema }),
  positional: ["plugin"],
  effect: "read",
  routes: [pluginsStatus],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(pluginsStatus, input);
    if (!read.ok) return read;
    return ok({
      summary: `plugin ${read.value.id}: ${read.value.state}`,
      content: read.value,
    });
  },
});

const trust = defineCommand({
  name: "plugin.trust",
  summary: "Approve a plugin's current content",
  description:
    "Approve what the plugin folder holds now: lophn reads the plugin's current hash and approves that content. Files changed later need a new approval. Only the person can do this; an agent gets forbidden.",
  input: z.strictObject({ plugin: pluginIdSchema }),
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsReload, pluginsStatus, pluginsTrust],
  workspaces: [],
  run: async (input, ctx) => {
    // core가 폴더를 지켜보지 않아 status의 hash가 낡았을 수 있다. 지금 폴더를 다시 읽게 한 뒤 그 hash를 승인한다.
    const reread = await ctx.core.read(pluginsReload, input);
    if (!reread.ok) return reread;
    const current = await ctx.core.read(pluginsStatus, input);
    if (!current.ok) return current;
    if (current.value.sha256 === null) {
      return err({
        code: "conflict",
        message: `plugin ${input.plugin} is invalid and cannot be approved: ${current.value.problem?.message ?? "see plugin status"}`,
      });
    }
    const trusted = await ctx.core.read(pluginsTrust, {
      plugin: input.plugin,
      sha256: current.value.sha256,
    });
    if (!trusted.ok) return trusted;
    return ok({
      summary: `approved plugin ${input.plugin} (${current.value.sha256.slice(0, 12)})`,
      content: { plugin: input.plugin, sha256: current.value.sha256 },
    });
  },
});

const untrust = defineCommand({
  name: "plugin.untrust",
  summary: "Withdraw a plugin's approval",
  description:
    "Withdraw the approval: the plugin stops loading and its backend process is stopped. Only the person can do this.",
  input: z.strictObject({ plugin: pluginIdSchema }),
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsUntrust],
  workspaces: [],
  run: async (input, ctx) => {
    const done = await ctx.core.read(pluginsUntrust, input);
    if (!done.ok) return done;
    return ok({
      summary: `withdrew the approval of plugin ${input.plugin}`,
      content: done.value,
    });
  },
});

const remove = defineCommand({
  name: "plugin.delete",
  summary: "Delete an installed plugin",
  description:
    "Remove a machine plugin's trust, off flag, folder, copies, and settings. Only the person can do this; bundled plugins cannot be deleted.",
  input: z.strictObject({ plugin: pluginIdSchema }),
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsDelete],
  workspaces: [],
  run: async (input, ctx) => {
    const done = await ctx.core.read(pluginsDelete, input);
    if (!done.ok) return done;
    return ok({
      summary: `deleted plugin ${input.plugin}`,
      content: done.value,
    });
  },
});

const toggle = z.strictObject({
  plugin: pluginIdSchema.optional(),
  all: z.boolean().optional(),
});

// enable과 disable은 같은 route를 반대 값으로 부른다.
const setEnabledRun =
  (enabled: boolean): Command["run"] =>
  async (raw, ctx) => {
    const input = raw as z.output<typeof toggle>;
    if ((input.plugin === undefined) === (input.all !== true)) {
      return err({
        code: "invalid_input",
        message: "give a plugin id or --all, not both",
      });
    }
    const done = await ctx.core.read(pluginsSetEnabled, {
      plugin: input.all === true ? "*" : input.plugin,
      enabled,
    });
    if (!done.ok) return done;
    return ok({
      summary: `${done.value.plugins.length} plugins are off`,
      content: { off: done.value.plugins },
    });
  };

const enable = defineCommand({
  name: "plugin.enable",
  summary: "Turn a plugin on",
  description:
    "Turn a plugin on. A plugin that is not approved or is invalid stays unloaded. Give a plugin id, or --all for every plugin. The result lists the ids that are off now.",
  input: toggle,
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsSetEnabled],
  workspaces: WORKSPACE_KINDS,
  run: setEnabledRun(true),
});

const disable = defineCommand({
  name: "plugin.disable",
  summary: "Turn a plugin off",
  description:
    "Turn a plugin off: nothing of it loads, approved or not. Use it to see how things work without the plugin. Give a plugin id, or --all for every plugin. The result lists the ids that are off now.",
  input: toggle,
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsSetEnabled],
  workspaces: WORKSPACE_KINDS,
  run: setEnabledRun(false),
});

const reload = defineCommand({
  name: "plugin.reload",
  summary: "Read a plugin folder again and reload it",
  description:
    "Read the plugin folder again (a new folder works too), check its declaration, bundle its ui, restart its backend and, when a window is attached, wait a few seconds for its first render. The answer lists declaration issues, the bundle and backend results and what the windows rendered. Use it after changing plugin files.",
  input: z.strictObject({ plugin: pluginIdSchema }),
  positional: ["plugin"],
  effect: "write",
  routes: [pluginsReload],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const done = await ctx.core.read(pluginsReload, input);
    if (!done.ok) return done;
    return ok({
      summary:
        done.value.check.length === 0
          ? `reloaded plugin ${input.plugin}`
          : `plugin ${input.plugin} has ${done.value.check.length} declaration issues`,
      content: done.value,
    });
  },
});

const failures = defineCommand({
  name: "plugin.failures",
  summary: "Read plugin failures",
  description:
    "Read recorded plugin failures (declaration problems, bundle and backend failures, errors from handlers and screens), oldest first. Give a plugin id to read one plugin. Filter by since (inclusive) and limit.",
  input: pluginsFailures.input,
  positional: ["plugin"],
  effect: "read",
  routes: [pluginsFailures],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(pluginsFailures, input);
    if (!read.ok) return read;
    return ok({
      summary: read.value.truncated
        ? `${read.value.failures.length} failures (older ones exist; narrow with since)`
        : `${read.value.failures.length} failures`,
      content: read.value,
      arrayKeys: ["failures"],
    });
  },
});

const logs = defineCommand({
  name: "plugin.logs",
  summary: "Read a plugin's log lines",
  description:
    "Read a plugin's log lines, oldest first: what its backend printed (stdout as log, stderr as error) and what its screen code logged (source ui). Filter by source, since (inclusive) and limit.",
  input: pluginsLogs.input,
  positional: ["plugin"],
  effect: "read",
  routes: [pluginsLogs],
  workspaces: WORKSPACE_KINDS,
  run: async (input, ctx) => {
    const read = await ctx.core.read(pluginsLogs, input);
    if (!read.ok) return read;
    return ok({
      summary: read.value.truncated
        ? `${read.value.lines.length} lines (older lines exist; narrow with since)`
        : `${read.value.lines.length} lines`,
      content: read.value,
      arrayKeys: ["lines"],
    });
  },
});

const slots = defineCommand({
  name: "plugin.slots",
  summary: "Read the slots a plugin can fill",
  description:
    "Read every slot (a place in the screen): its form, whether it adds or changes, who may fill it (machine plugin, app), the props a component receives as JSON Schema, and which contributions are standing in it now with their state (on, fallback, off). live is empty when no window is attached. Read it before writing a plugin ui.",
  input: z.strictObject({}),
  effect: "read",
  routes: [pluginsSlots],
  workspaces: WORKSPACE_KINDS,
  run: async (_input, ctx) => {
    const read = await ctx.core.read(pluginsSlots, {});
    if (!read.ok) return read;
    const fallbacks = read.value.slots.filter((s) =>
      s.live.some((l) => l.state === "fallback"),
    ).length;
    return ok({
      summary: `${read.value.slots.length} slots, ${fallbacks} with a fallback`,
      content: read.value,
      arrayKeys: ["slots"],
    });
  },
});

export const PLUGIN_COMMANDS = [
  list,
  status,
  trust,
  untrust,
  remove,
  enable,
  disable,
  reload,
  failures,
  logs,
  slots,
];
