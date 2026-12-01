import type { ContactBook } from "../../protocol/lophn-agent/contacts.ts";
import { lophnIdOf } from "../../protocol/lophn-agent/workspaces.ts";
import type {
  ObjectDeclarations,
  SettingsReference,
} from "../object-graph/declare.ts";
import { agentContactsSetting } from "./book.ts";

function contactReference(
  kind: "app" | "project" | "agent",
  matches: (workspace: string, agent: string, target: string) => boolean,
): SettingsReference {
  return {
    name: `contacts.${kind}`,
    to: kind,
    by: "id",
    key: agentContactsSetting.key,
    on_delete: "cascade",
    find: (settings, target) =>
      Object.entries(settings.get(agentContactsSetting) ?? {}).reduce(
        (count, [workspace, entries]) =>
          count +
          entries.filter(({ agent }) => matches(workspace, agent, target))
            .length,
        0,
      ),
    remove(settings, target) {
      const book = settings.get(agentContactsSetting) ?? {};
      const next: ContactBook = {};
      let changed = false;
      for (const [workspace, entries] of Object.entries(book)) {
        const kept = entries.filter(
          ({ agent }) => !matches(workspace, agent, target),
        );
        if (kept.length !== entries.length) changed = true;
        if (kept.length > 0) next[workspace] = kept;
      }
      return changed
        ? [{ key: agentContactsSetting.key, action: "set", value: next }]
        : [];
    },
  };
}

export const CONTACT_OBJECTS: ObjectDeclarations = {
  settings: [
    contactReference("agent", (_workspace, agent, target) => agent === target),
    ...(["app", "project"] as const).map((kind) =>
      contactReference(
        kind,
        (workspace, agent, target) =>
          workspace === target || agent === lophnIdOf({ kind, id: target }),
      ),
    ),
  ],
};
