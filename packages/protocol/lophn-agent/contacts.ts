import { z } from "zod";
import { idSchema } from "../base/ids.ts";
import { defineMemory } from "../base/route.ts";
import {
  agentIdSchema,
  workspaceNameSchema,
  workspaceSchema,
} from "./workspaces.ts";

export const AGENT_CONTACTS_SETTING = "lophn-agent.contacts";

const workspaceKeySchema = z.union([
  z.literal("home"),
  idSchema("prj"),
  idSchema("app"),
]);
const contactFields = {
  agent: agentIdSchema,
  label: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().min(1).max(500).optional(),
};

export const agentContactSchema = z.strictObject(contactFields);
export const contactBookSchema = z.record(
  workspaceKeySchema,
  z.array(agentContactSchema),
);
export type AgentContact = z.infer<typeof agentContactSchema>;
export type ContactBook = z.infer<typeof contactBookSchema>;

const contactWorkspaceSchema = z.strictObject({
  workspace: workspaceSchema.nullable(),
  name: z.string(),
  address: workspaceNameSchema,
});
const contactTargetSchema = z.strictObject({
  agent: agentIdSchema,
  workspace: workspaceSchema.nullable(),
  name: z.string(),
  handle: z.string(),
  description: z.string().optional(),
});
export type ContactWorkspace = z.infer<typeof contactWorkspaceSchema>;
export type ContactTarget = z.infer<typeof contactTargetSchema>;

export const contactDirectorySchema = z.strictObject({
  book: contactBookSchema,
  workspaces: z.array(contactWorkspaceSchema),
  targets: z.array(contactTargetSchema),
});
export type ContactDirectory = z.infer<typeof contactDirectorySchema>;

const contactChangeSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("add"), ...contactFields }),
  z.strictObject({ kind: z.literal("update"), ...contactFields }),
  z.strictObject({ kind: z.literal("remove"), agent: agentIdSchema }),
  z.strictObject({
    kind: z.literal("import"),
    agents: z.array(agentIdSchema).min(1),
  }),
]);
export type ContactChange = z.infer<typeof contactChangeSchema>;

export const contactsRead = defineMemory({
  resource: "agent_contacts",
  method: "read",
  name: "agent.contacts.read",
  reads: [
    "agents",
    "projects",
    "apps",
    { name: "settings", id: () => AGENT_CONTACTS_SETTING },
  ],
  input: z.strictObject({}),
  output: contactDirectorySchema,
  actors: ["user"],
  errors: ["unauthorized", "forbidden", "unavailable", "internal"],
});

export const contactsChange = defineMemory({
  resource: "agent_contacts",
  method: "change",
  name: "agent.contacts.change",
  input: z.strictObject({
    workspace: workspaceSchema.nullable(),
    change: contactChangeSchema,
  }),
  output: z.strictObject({ book: contactBookSchema }),
  actors: ["user"],
  errors: [
    "invalid_input",
    "unauthorized",
    "forbidden",
    "not_found",
    "conflict",
    "unavailable",
    "internal",
  ],
});

export const contactsCallable = defineMemory({
  resource: "agent_contacts",
  method: "callable",
  name: "agent.contacts.callable",
  input: z.strictObject({}),
  output: z.strictObject({
    contacts: z.array(
      z.strictObject({
        handle: z.string(),
        name: z.string(),
        description: z.string().optional(),
        label: contactFields.label,
        note: contactFields.note,
        workspace: workspaceNameSchema,
      }),
    ),
  }),
  actors: ["agent"],
  errors: ["forbidden", "not_found", "unavailable", "internal"],
});

export const CONTACT_ROUTES = [
  contactsRead,
  contactsChange,
  contactsCallable,
] as const;

export function contactWorkspaceKey(
  workspace: z.infer<typeof workspaceSchema> | null,
): string {
  return workspace?.id ?? "home";
}

export function contactSpawnCommand(
  handle: string,
  address: z.infer<typeof workspaceNameSchema>,
): string {
  return `lophn spawn ${handle} --workspace '${JSON.stringify(address)}' --body "..."`;
}
