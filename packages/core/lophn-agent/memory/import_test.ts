import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createSql } from "../../storage/ledger/sqlite.ts";
import { importMemoryFiles } from "./import.ts";
import { memoryText } from "./inject.ts";
import { MEMORY_SCHEMA_STEP } from "./schema.ts";
import { entriesOf } from "./store.ts";
import { APP, PRJ } from "./test-ledger.ts";

const AGT = "agt_0aaaaaaaaaaaaaaaaaaaaaaaaa";

// 옛 file을 항목으로 옮기다 글을 잃거나 바꾸면 사람의 memory가 사라진다. 옮긴 뒤에야 file이 지워지고, 다시 돌려도 겹치지 않는다.
test("옛 memory file 넷의 비지 않은 모든 줄이 같은 범위의 항목에 바뀌지 않은 글로 들어가고 file은 없어지며 다시 돌려도 항목이 겹치지 않는다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-memory-import-"));
  try {
    const home = [
      "Works nights",
      "and prefers short answers",
      "",
      "- first item",
      "  continued line",
      "  - nested item",
      `- Mahas (${APP}) is for invoices`,
      "",
      "1. ordered one",
      "2) ordered two",
      "",
      "plain paragraph",
      "",
    ].join("\n");
    const files: Record<string, string> = {
      "home/memory.md": home,
      [`projects/${PRJ}/memory.md`]:
        "- ship fridays\n- no deploys on mondays\n",
      [`apps/${APP}/memory.md`]: `keep the icon\n\nsee ${PRJ} for the plan\n`,
      [`agent-memory/${AGT}.md`]: "- likes tables\n- ".concat("x".repeat(9000)),
    };
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(root, path, ".."), { recursive: true });
      await writeFile(join(root, path), text);
    }
    const db = new DatabaseSync(":memory:");
    db.exec(MEMORY_SCHEMA_STEP.sql);
    const conn = {
      sql: createSql(db, () => true),
      exec: (s: string) => db.exec(s),
    };
    let n = 0;
    const ids = {
      newId: (prefix: string) => `${prefix}_${String(++n).padStart(26, "0")}`,
    };

    assert.ok((await importMemoryFiles(root, conn, ids)).ok);
    const scopes = {
      "home/memory.md": { kind: "global" },
      [`projects/${PRJ}/memory.md`]: {
        kind: "workspace",
        workspace: { kind: "project", id: PRJ },
      },
      [`apps/${APP}/memory.md`]: {
        kind: "workspace",
        workspace: { kind: "app", id: APP },
      },
      [`agent-memory/${AGT}.md`]: { kind: "agent", agent: AGT },
    } as const;
    for (const [path, scope] of Object.entries(scopes)) {
      const entries = entriesOf(conn.sql, scope as never);
      const lines = files[path]!.split("\n").filter(
        (line) => line.trim() !== "",
      );
      assert.deepEqual(
        entries.flatMap((entry) => entry.text.split("\n")),
        lines,
        path,
      );
    }
    // 목록 줄마다 한 항목이고, 이어진 줄은 그 항목에 든다.
    const homeTexts = entriesOf(conn.sql, { kind: "global" }).map(
      (e) => e.text,
    );
    assert.deepEqual(homeTexts, [
      "Works nights\nand prefers short answers",
      "- first item\n  continued line\n  - nested item",
      `- Mahas (${APP}) is for invoices`,
      "1. ordered one",
      "2) ordered two",
      "plain paragraph",
    ]);
    // 싣는 글은 그 줄들과 id마다의 지금 이름을 싣는다.
    const loaded = memoryText(
      entriesOf(conn.sql, { kind: "global" }),
      new Map([[APP, { line: "app Mahas, slug mahas", archived: false }]]),
    );
    assert.ok(
      loaded.includes(
        `Mahas (${APP} (now: app Mahas, slug mahas)) is for invoices`,
      ),
    );
    assert.ok(loaded.includes("  continued line"));
    // file은 없어지고 비게 된 agent-memory 폴더도 없어진다.
    assert.deepEqual((await readdir(root)).sort(), [
      "apps",
      "home",
      "projects",
    ]);
    await assert.rejects(stat(join(root, "home/memory.md")));

    // commit 뒤 file을 지우기 전에 멈췄다가 다시 도는 경우: 항목은 겹치지 않고 file만 지워진다.
    const before = db.prepare("select count(*) as n from memory_entries").get();
    await writeFile(join(root, "home/memory.md"), home);
    assert.ok((await importMemoryFiles(root, conn, ids)).ok);
    assert.deepEqual(
      db.prepare("select count(*) as n from memory_entries").get(),
      before,
    );
    await assert.rejects(stat(join(root, "home/memory.md")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

// 옮기지 못하는 file 하나가 시작을 막거나 글을 잃게 하면 안 된다. 바이트는 그대로 남고 나머지 file은 옮겨진다.
test("UTF-8이 아닌 memory file과 agt_가 아닌 id의 file은 바이트 그대로 남고 step은 성공하며 나머지는 옮겨진다", async () => {
  const root = await mkdtemp(join(tmpdir(), "lophn-memory-import-bad-"));
  try {
    const bad = Buffer.from([0x61, 0xff, 0xfe, 0x62]);
    await mkdir(join(root, "home"), { recursive: true });
    await mkdir(join(root, "agent-memory"), { recursive: true });
    await writeFile(join(root, "home/memory.md"), bad);
    await writeFile(join(root, "agent-memory/coding_claude.md"), "- note");
    await writeFile(join(root, `agent-memory/${AGT}.md`), "- likes tables");
    const db = new DatabaseSync(":memory:");
    db.exec(MEMORY_SCHEMA_STEP.sql);
    const conn = {
      sql: createSql(db, () => true),
      exec: (s: string) => db.exec(s),
    };
    const logged: string[] = [];
    const result = await importMemoryFiles(
      root,
      conn,
      { newId: (prefix) => `${prefix}_${"0".repeat(26)}` },
      (event) => logged.push(event),
    );
    assert.ok(result.ok);
    assert.deepEqual(entriesOf(conn.sql, { kind: "global" }).length, 0);
    assert.equal(
      entriesOf(conn.sql, { kind: "agent", agent: AGT } as never).length,
      1,
    );
    assert.deepEqual(
      await readFile(join(root, "home/memory.md.unmigrated")),
      bad,
    );
    await readFile(join(root, "agent-memory/coding_claude.md"), "utf8");
    assert.deepEqual(logged.sort(), ["memory_file_kept", "memory_file_left"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
