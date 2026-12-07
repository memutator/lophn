import assert from "node:assert/strict";
import { test } from "node:test";
import { ok } from "../../base/mod.ts";
import {
  type ContactDirectory,
  contactBookSchema,
} from "../../protocol/lophn-agent/contacts.ts";
import type { AgentCard } from "../../protocol/lophn-agent/mod.ts";
import {
  CONTACTS_IGNORE_PATH,
  CONTACTS_IGNORE_TEXT,
  CONTACTS_MARK,
  CONTACTS_PATH,
  LEGACY_CONTACTS_PATH,
} from "../../protocol/projects/lophn-files.ts";
import { changeContactBook } from "./book.ts";
import { type ContactsFs, contactsText, createContacts } from "./mod.ts";

function card(handle: string, runtime = "lophn"): AgentCard {
  return {
    handle,
    name: handle,
    workspace: null,
    runtime,
    modality: { input: ["text"], output: ["text"] },
    replies: [],
    diff: { plus: [], minus: [] },
    notes: [],
  };
}

// 사람의 file을 덮거나 같은 내용을 다시 쓰면 곤란하다.
test("contacts write once, preserve user files, and retire only untracked generated contacts", async () => {
  const oldContacts = `${CONTACTS_MARK}\nOld contacts\n`;
  const files = new Map<string, string>([
    [`/a/${CONTACTS_PATH}`, "# my own notes\n"],
    [`/b/${LEGACY_CONTACTS_PATH}`, oldContacts],
    [`/c/${LEGACY_CONTACTS_PATH}`, oldContacts],
    [`/c/${CONTACTS_IGNORE_PATH}`, "# custom ignore rules\n"],
    [`/d/${LEGACY_CONTACTS_PATH}`, "# my old notes\n"],
  ]);
  let writes = 0;
  const fs: ContactsFs = {
    read: async (path) => files.get(path) ?? null,
    isDirectory: async (path) => path !== "/gone",
    mkdir: async () => undefined,
    create: async (path, text) => {
      assert.ok(!files.has(path));
      files.set(path, text);
    },
    write: async (path, text) => {
      writes += 1;
      files.set(path, text);
    },
    rename: async (from, to) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    isUntrackedOrIgnored: async (root) => root !== "/c",
    remove: async (path) => {
      files.delete(path);
    },
  };
  const project = {
    kind: "project",
    id: "prj_01hzzzzzzzzzzzzzzzzzzzzzza",
  } as const;
  const logs: string[] = [];
  const contacts = createContacts({
    fs,
    log: (message) => logs.push(message),
    locations: () => [
      { path: "/a", workspace: project },
      { path: "/b", workspace: project },
      { path: "/c", workspace: project },
      { path: "/d", workspace: project },
      { path: "/gone", workspace: project },
    ],
    cards: async () =>
      ok([card("zed"), card("coding", "claude"), card("lophn"), card("abe")]),
  });

  await contacts.write();
  await contacts.write();

  assert.equal(files.get(`/a/${CONTACTS_PATH}`), "# my own notes\n");
  assert.ok(!files.has(`/a/${CONTACTS_IGNORE_PATH}`));
  assert.ok(!files.has(`/b/${LEGACY_CONTACTS_PATH}`));
  assert.equal(files.get(`/b/${CONTACTS_IGNORE_PATH}`), CONTACTS_IGNORE_TEXT);
  assert.equal(files.get(`/c/${LEGACY_CONTACTS_PATH}`), oldContacts);
  assert.equal(
    files.get(`/c/${CONTACTS_IGNORE_PATH}`),
    "# custom ignore rules\n",
  );
  assert.equal(files.get(`/d/${LEGACY_CONTACTS_PATH}`), "# my old notes\n");
  assert.equal(logs.length, 1);
  assert.equal(writes, 3);
  assert.ok(!files.has(`/gone/${CONTACTS_PATH}`));
  const text = files.get(`/b/${CONTACTS_PATH}`)!;
  assert.equal(text.split("\n")[0], CONTACTS_MARK);
  const handles = [...text.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(handles, ["lophn", "abe", "coding", "zed"]);
});

test("import stays scoped, preserves existing labels and prints the original workspace address", () => {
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

  const [contact] = added.value["home"]!;
  const text = contactsText(
    [],
    [{ contact: contact!, target, workspace: original }],
  );
  assert.match(text, /Code review/);
  assert.match(text, /Ask for edge cases/);
  assert.match(
    text,
    /lophn spawn reviewer --workspace '\{"project":"review"\}' --body/,
  );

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
