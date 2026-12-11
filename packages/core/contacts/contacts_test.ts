import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import {
  type ContactDirectory,
  contactBookSchema,
} from "../../protocol/lophn-agent/contacts.ts";
import { changeContactBook } from "./book.ts";

test("import stays scoped, preserves existing labels", () => {
  const workspace = {
    kind: "project",
    id: "prj_00000000000000000000000001",
  } as const;
  const agent = "agt_00000000000000000000000001";
  const original = {
    workspace,
    address: { project: "review" },
    name: "Review",
  } as const;
  const target = { agent, workspace, name: "Reviewer", handle: "reviewer" };
  const directory: ContactDirectory = {
    book: {},
    workspaces: [
      { workspace: null, address: { home: true }, name: "Home" },
      original,
    ],
    targets: [target],
  };
  const added = changeContactBook(directory, null, {
    kind: "add",
    agent,
    label: "Code review",
    note: "Ask for edge cases",
  });
  assert.ok(added.ok);
  assert.ok(contactBookSchema.safeParse(added.value).success);
  const withContact = { ...directory, book: added.value };
  const duplicate = changeContactBook(withContact, null, {
    kind: "import",
    agents: [agent, agent],
  });
  assert.deepEqual(duplicate, added);
  const refused = changeContactBook(withContact, workspace, {
    kind: "import",
    agents: [agent],
  });
  assert.ok(!refused.ok && refused.error.code === "not_found");

  const edited = changeContactBook(withContact, null, {
    kind: "update",
    agent,
    label: "Review team",
  });
  assert.deepEqual(edited, ok({ home: [{ agent, label: "Review team" }] }));
  assert.deepEqual(
    changeContactBook(withContact, null, { kind: "remove", agent }),
    ok({}),
  );
});
