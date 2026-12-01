import { err, ok, type Result } from "../../base/mod.ts";
import { declareSetting } from "../../protocol/config/mod.ts";
import {
  AGENT_CONTACTS_SETTING,
  type AgentContact,
  type ContactBook,
  type ContactChange,
  type ContactDirectory,
  contactBookSchema,
  contactWorkspaceKey,
} from "../../protocol/lophn-agent/contacts.ts";
import type { Workspace } from "../../protocol/lophn-agent/workspaces.ts";

export const agentContactsSetting = declareSetting({
  key: AGENT_CONTACTS_SETTING,
  type: contactBookSchema,
  description:
    "Agent contacts and their labels and notes, grouped by workspace. Only the person changes them.",
  default: {},
  internal: true,
});

export function changeContactBook(
  directory: ContactDirectory,
  workspace: Workspace | null,
  change: ContactChange,
): Result<ContactBook> {
  const key = contactWorkspaceKey(workspace);
  if (
    !directory.workspaces.some(
      (one) => contactWorkspaceKey(one.workspace) === key,
    )
  ) {
    return err({ code: "not_found", message: "workspace is unavailable" });
  }
  const current = directory.book[key] ?? [];
  const existing = new Map(current.map((one) => [one.agent, one]));
  if (change.kind === "remove") {
    if (!existing.delete(change.agent))
      return err({ code: "not_found", message: "contact not found" });
  } else if (change.kind === "update") {
    if (!existing.has(change.agent))
      return err({ code: "not_found", message: "contact not found" });
    const { kind: _kind, ...entry } = change;
    existing.set(change.agent, entry);
  } else {
    let entries: AgentContact[];
    if (change.kind === "add") {
      if (existing.has(change.agent))
        return err({ code: "conflict", message: "contact already exists" });
      const { kind: _kind, ...entry } = change;
      entries = [entry];
    } else {
      entries = [...new Set(change.agents)]
        .filter((agent) => !existing.has(agent))
        .map((agent) => ({ agent }));
    }
    for (const entry of entries) {
      const target = directory.targets.find((one) => one.agent === entry.agent);
      if (
        target === undefined ||
        contactWorkspaceKey(target.workspace) === key
      ) {
        return err({
          code: "not_found",
          message: "agent in another active workspace not found",
        });
      }
      existing.set(entry.agent, entry);
    }
  }
  const next = { ...directory.book };
  if (existing.size === 0) delete next[key];
  else next[key] = [...existing.values()];
  return ok(next);
}
