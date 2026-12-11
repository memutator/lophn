import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { WORKSPACE_SCHEMA_VERSION } from "./workspace-layout.ts";
import { createWorkspaceLayoutStore } from "./workspace-layout-store.ts";

const PROJECT = "prj_00000000000000000000000000";
const MACHINE = "mch_00000000000000000000000000";
const SESSION = "ses_00000000000000000000000000";
const CORE_TAB = "tab_00000000000000000000000000";
const BOUNDS = { x: 0, y: 0, width: 400, height: 300 };

function tab(path: string) {
  return { kind: "document_editor", key: path, path };
}

async function withRoot(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "lophn-workspace-"));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("옛 layouts/ 파일이 있어도 읽지 않고 workspace 파일이 없으면 null이다", async () => {
  await withRoot(async (root) => {
    await mkdir(join(root, "shell", "layouts"), { recursive: true });
    await writeFile(
      join(root, "shell", "layouts", `${PROJECT}.json`),
      JSON.stringify({ schema_version: 7 }),
    );
    assert.deepEqual(await createWorkspaceLayoutStore(root).read(PROJECT), {
      ok: true,
      value: null,
    });
  });
});

test("판 15 파일에서 공통 칸(machine, owner, handed_tab)이 없는 탭은 없이, 있는 탭은 그 칸과 함께 쓴 대로 읽힌다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const layout = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [
            tab("/a.md"),
            {
              ...tab("/b.md"),
              machine: MACHINE,
              owner: SESSION,
              handed_tab: CORE_TAB,
            },
          ],
          selected_tab: "/b.md",
          groups: [
            {
              layout: {
                dir: "column",
                ratio: 0.3,
                a: { tab: "/a.md" },
                b: { tab: "/b.md" },
              },
              focus: "/b.md",
            },
          ],
          detached: [],
        },
      },
    };
    assert.deepEqual(await store.write("home", layout), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await store.read("home"), {
      ok: true,
      value: {
        ok: true,
        layout: { schema_version: WORKSPACE_SCHEMA_VERSION, ...layout },
      },
    });
    // 꼴이 틀린 공통 칸은 저장하지 않는다.
    for (const field of ["machine", "owner", "handed_tab"]) {
      const wrong = structuredClone(layout);
      wrong.desks._default.tabs[0] = {
        ...tab("/a.md"),
        [field]: "nope",
      } as never;
      assert.equal((await store.write("home", wrong)).ok, false);
    }
  });
});

test("터미널 탭은 저장하지 않고, 옛 파일에 남아 있어도 읽을 때 건너뛰고 배치를 고친다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const terminal = (key: string, extra: object = {}) => ({
      kind: "terminal",
      key,
      project_folder: "/work",
      ...extra,
    });
    const withTerminal = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [terminal("t-plain"), tab("/a.md"), tab("/b.md")],
          selected_tab: "t-plain",
          groups: [
            {
              layout: {
                dir: "row",
                ratio: 0.5,
                a: { tab: "t-plain" },
                b: { tab: "/a.md", stack: ["/a.md", "/b.md"] },
              },
              focus: "t-plain",
            },
          ],
          detached: [
            {
              tab: terminal("t-det"),
              bounds: { x: 10, y: 20, width: 400, height: 300 },
            },
          ],
        },
      },
    };
    assert.equal((await store.write("home", withTerminal)).ok, false);

    // 옛 판 파일에 터미널 탭이 남아 있어도 깨지지 않고 터미널만 걷어내어 읽는다.
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    await writeFile(
      join(root, "shell", "workspaces", "home.json"),
      JSON.stringify({
        schema_version: WORKSPACE_SCHEMA_VERSION,
        ...withTerminal,
      }),
    );
    assert.deepEqual(await store.read("home"), {
      ok: true,
      value: {
        ok: true,
        layout: {
          schema_version: WORKSPACE_SCHEMA_VERSION,
          active_desk: "_default",
          desks: {
            _default: {
              label: "Main",
              tabs: [tab("/a.md"), tab("/b.md")],
              selected_tab: "/a.md",
              groups: [
                {
                  layout: { tab: "/a.md", stack: ["/a.md", "/b.md"] },
                  focus: "/a.md",
                },
              ],
              detached: [],
            },
          },
        },
      },
    });
  });
});

test("범위 밖 ratio는 저장하지 않는다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const desk = (over: object) => ({
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [tab("/a.md"), tab("/b.md"), tab("/c.md")],
          selected_tab: "/a.md",
          detached: [],
          ...over,
        },
      },
    });
    const wild = await store.write(
      "home",
      desk({
        groups: [
          {
            layout: {
              dir: "row",
              ratio: 0.99,
              a: { tab: "/a.md" },
              b: { tab: "/b.md" },
            },
            focus: "/a.md",
          },
        ],
      }),
    );
    assert.ok(!wild.ok && wild.error.code === "invalid_input");
  });
});

test("tab을 둘로 만들거나 group 규칙을 어긴 layout은 저장하지 않는다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const desk = (over: object) => ({
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [tab("/a.md"), tab("/b.md"), tab("/c.md"), tab("/d.md")],
          selected_tab: "/a.md",
          groups: [],
          detached: [],
          ...over,
        },
      },
    });
    const pair = (a: string, b: string, focus = a) => ({
      layout: { dir: "row", ratio: 0.5, a: { tab: a }, b: { tab: b } },
      focus,
    });
    const results = [
      // 붙어 있지 않다.
      desk({ groups: [pair("/a.md", "/c.md")] }),
      // leaf 순서와 tabs 순서가 다르다.
      desk({ groups: [pair("/b.md", "/a.md")] }),
      // 한 tab이 두 group에 든다.
      desk({ groups: [pair("/a.md", "/b.md"), pair("/b.md", "/c.md")] }),
      // leaf가 1개다.
      desk({ groups: [{ layout: { tab: "/a.md" }, focus: "/a.md" }] }),
      // focus가 leaf가 아니다.
      desk({ groups: [pair("/a.md", "/b.md", "/c.md")] }),
    ].map((layout) => store.write("home", layout));
    for (const result of await Promise.all(results)) {
      assert.ok(!result.ok && result.error.code === "invalid_input");
    }
    assert.deepEqual(await store.read("home"), { ok: true, value: null });

    // 4개 leaf까지는 저장된다.
    const four = {
      dir: "column",
      ratio: 0.5,
      a: pair("/a.md", "/b.md").layout,
      b: pair("/c.md", "/d.md").layout,
    };
    assert.deepEqual(
      await store.write(
        "home",
        desk({ groups: [{ layout: four, focus: "/c.md" }] }),
      ),
      { ok: true, value: null },
    );
  });
});

test("다중 칸 split의 숨은 stack은 저장을 거절하고, 옛 파일에 남아 있으면 읽을 때 일반 tab으로 풀어 잃지 않는다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const desk = (tabs: object[], pane: object) => ({
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs,
          selected_tab: "/b.md",
          groups: [
            {
              layout: { dir: "row", ratio: 0.5, a: { tab: "/t.md" }, b: pane },
              focus: "/t.md",
            },
          ],
          detached: [],
        },
      },
    });
    const stacked = desk(
      [tab("/t.md"), tab("/c.md"), tab("/a.md"), tab("/b.md"), tab("/z.md")],
      { tab: "/c.md", stack: ["/a.md", "/b.md", "/c.md"] },
    );
    const rejected = await store.write("home", stacked);
    assert.ok(!rejected.ok && rejected.error.code === "invalid_input");

    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    await writeFile(
      join(root, "shell", "workspaces", "home.json"),
      JSON.stringify({
        schema_version: WORKSPACE_SCHEMA_VERSION,
        ...stacked,
      }),
    );
    const read = await store.read("home");
    assert.ok(read.ok && read.value?.ok);
    const main = read.value.layout.desks._default!;
    assert.deepEqual(
      main.tabs.map((item) => item.key),
      ["/t.md", "/b.md", "/a.md", "/c.md", "/z.md"],
    );
    assert.deepEqual(main.groups[0]!.layout, {
      dir: "row",
      ratio: 0.5,
      a: { tab: "/t.md" },
      b: { tab: "/b.md" },
    });
    assert.equal(main.groups[0]!.focus, "/b.md");
  });
});

test("agent 탭과 자격 있는 terminal 탭(coding agent·split shell·이름 붙인 shell)만 저장되고 단독 무명 shell과 host: 터미널은 거절된다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const validLayout = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [
            {
              kind: "agent",
              key: "agent:lophn:1",
              session: SESSION,
              agent: "lophn_home",
              workspace: "home",
              title: "Refactor layout",
              draft_key: SESSION,
              draft_text: "check split slot",
            },
            tab("/editor.ts"),
            {
              kind: "terminal",
              key: "terminal-split",
              cwd: "/repo",
              project_folder: `${PROJECT}_0`,
              terminal_ref: "trm_1",
            },
            {
              kind: "terminal",
              key: "terminal-coding",
              harness: "claude-code",
              cli_session_id: "cli_session_latest",
              view: "gui",
              cwd: "/repo",
              project_folder: `${PROJECT}_0`,
              title: "Fix gravity",
              session_id: SESSION,
              terminal_ref: "trm_2",
            },
            {
              kind: "terminal",
              key: "terminal-named",
              cwd: "/repo",
              title: "Dev Server",
            },
          ],
          selected_tab: "agent:lophn:1",
          groups: [
            {
              layout: {
                dir: "row",
                ratio: 0.5,
                a: { tab: "/editor.ts" },
                b: { tab: "terminal-split" },
              },
              focus: "/editor.ts",
            },
          ],
          detached: [
            {
              tab: {
                kind: "terminal",
                key: "terminal-det-named",
                cwd: "/repo",
                title: "Logs",
              },
              bounds: BOUNDS,
            },
          ],
        },
      },
    };
    assert.deepEqual(await store.write(PROJECT, validLayout), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await store.read(PROJECT), {
      ok: true,
      value: {
        ok: true,
        layout: {
          schema_version: WORKSPACE_SCHEMA_VERSION,
          ...validLayout,
        },
      },
    });

    // 단독 무명 일반 shell, host: 터미널, 빈 새 session 초안은 모두 거절된다.
    const invalidCases = [
      {
        kind: "terminal",
        key: "terminal-standalone-unnamed",
        cwd: "/repo",
      },
      {
        kind: "terminal",
        key: "host:tab_1",
        cwd: "/repo",
        title: "Agent shell",
      },
      {
        kind: "agent",
        key: "agent:empty",
        agent: "lophn_home",
        workspace: "home",
      },
    ];
    for (const invalidTab of invalidCases) {
      const bad = {
        active_desk: "_default",
        desks: {
          _default: {
            label: "Main",
            tabs: [invalidTab],
            selected_tab: invalidTab.key,
            groups: [],
            detached: [],
          },
        },
      };
      assert.equal((await store.write(PROJECT, bad)).ok, false);
    }
  });
});

test("다른 판 파일은 unsupported_schema로 읽고 고치지 않는다", async () => {
  await withRoot(async (root) => {
    const file = join(root, "shell", "workspaces", "home.json");
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    const text = JSON.stringify({ schema_version: 8, desks: {} });
    await writeFile(file, text);
    assert.deepEqual(await createWorkspaceLayoutStore(root).read("home"), {
      ok: true,
      value: { ok: false, reason: "unsupported_schema" },
    });
    assert.equal(await readFile(file, "utf8"), text);
  });
});

test("손상된 파일은 읽을 때 .bak으로 한 벌 남긴다", async () => {
  await withRoot(async (root) => {
    const file = join(root, "shell", "workspaces", "home.json");
    await mkdir(join(root, "shell", "workspaces"), { recursive: true });
    const text = '{"schema_version": 12, "desks": ';
    await writeFile(file, text);
    assert.deepEqual(await createWorkspaceLayoutStore(root).read("home"), {
      ok: true,
      value: { ok: false, reason: "corrupt" },
    });
    assert.equal(await readFile(`${file}.bak`, "utf8"), text);
  });
});

test("폴더 밖으로 나가는 workspace key는 읽기와 쓰기 모두 거절한다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    for (const workspace of ["../x", "a/b", "a\\b", "..", "", "x.json"]) {
      const read = await store.read(workspace);
      const write = await store.write(workspace, {});
      for (const result of [read, write]) {
        assert.ok(
          !result.ok && result.error.code === "invalid_input",
          workspace,
        );
      }
    }
  });
});

test("browser 탭의 keep_alive는 쓴 대로 읽히고 없는 옛 탭도 읽힌다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const layout = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [
            { kind: "browser", key: "b-old", url: "https://a.test/" },
            {
              kind: "browser",
              key: "b-keep",
              url: "https://b.test/",
              keep_alive: true,
            },
          ],
          selected_tab: "b-old",
          groups: [],
          detached: [],
        },
      },
    };
    assert.deepEqual(await store.write("home", layout), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await store.read("home"), {
      ok: true,
      value: {
        ok: true,
        layout: { schema_version: WORKSPACE_SCHEMA_VERSION, ...layout },
      },
    });
  });
});

test("판 13 layout의 commands는 core 가져오기가 성공하면 지금 판으로 옮겨 지우고, 실패하면 판 13을 유지해 다음에 다시 시도한다", async () => {
  await withRoot(async (root) => {
    const dir = join(root, "shell", "workspaces");
    await mkdir(dir, { recursive: true });
    const base = {
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [],
          selected_tab: null,
          groups: [],
          detached: [],
        },
      },
    };
    const commands = [{ id: "cmd_1", label: "Dev", command: "npm run dev" }];
    const filePath = join(dir, `${PROJECT}.json`);
    await writeFile(
      filePath,
      JSON.stringify({ schema_version: 13, ...base, commands }),
    );

    // 1. migrateCommands가 실패하면 판 13 파일과 commands를 그대로 유지한다.
    let shouldSucceed = false;
    const imported: { project: string; count: number }[] = [];
    const store = createWorkspaceLayoutStore(root, {
      async migrateCommands(project, list) {
        if (!shouldSucceed) return false;
        imported.push({ project, count: list.length });
        return true;
      },
    });
    const first = await store.read(PROJECT);
    assert.ok(first.ok && first.value?.ok);
    assert.equal(first.value.layout.schema_version, WORKSPACE_SCHEMA_VERSION);
    const onDiskFailed = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(onDiskFailed.schema_version, 13);
    assert.deepEqual(onDiskFailed.commands, commands);

    // 실패 상태에서 write가 와도 판 13 commands가 사라지지 않는다.
    assert.deepEqual(await store.write(PROJECT, base), {
      ok: true,
      value: null,
    });
    const afterWriteFailed = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(afterWriteFailed.schema_version, 13);
    assert.deepEqual(afterWriteFailed.commands, commands);

    // 2. 다음 시도에서 성공하면 core로 옮기고 지금 판으로 저장해 commands를 지운다.
    shouldSucceed = true;
    const second = await store.read(PROJECT);
    assert.ok(second.ok && second.value?.ok);
    assert.deepEqual(imported, [{ project: PROJECT, count: 1 }]);
    const onDiskMigrated = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(onDiskMigrated.schema_version, WORKSPACE_SCHEMA_VERSION);
    assert.equal("commands" in onDiskMigrated, false);

    // 3. 지금 판 write는 commands 필드를 거절한다.
    const rejected = await store.write(PROJECT, { ...base, commands });
    assert.ok(!rejected.ok && rejected.error.code === "invalid_input");
  });
});

test("leaf 하나의 bundle group은 label·group_id·collapsed와 함께 쓴 대로 읽히고, 쌓이지 않은 leaf 하나는 거절된다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const layout = (group: object) => ({
      active_desk: "_default",
      desks: {
        _default: {
          label: "Main",
          tabs: [tab("/a.md"), tab("/b.md"), tab("/c.md")],
          selected_tab: "/c.md",
          groups: [group],
          detached: [],
        },
      },
    });
    const bundle = {
      layout: { tab: "/a.md", stack: ["/a.md", "/b.md"] },
      focus: "/a.md",
      group_id: "wf:1/s1",
      label: "Step 1",
      collapsed: true,
    };
    assert.deepEqual(await store.write("home", layout(bundle)), {
      ok: true,
      value: null,
    });
    assert.deepEqual(await store.read("home"), {
      ok: true,
      value: {
        ok: true,
        layout: { schema_version: WORKSPACE_SCHEMA_VERSION, ...layout(bundle) },
      },
    });
    const single = await store.write(
      "home",
      layout({ layout: { tab: "/a.md" }, focus: "/a.md", label: "x" }),
    );
    assert.ok(!single.ok && single.error.code === "invalid_input");

    // bundle에서 알 수 없는 kind가 빠져 stack이 1개가 되면 group이 풀리고, 2개 이상 남으면 bundle이 남는다.
    await writeFile(
      join(root, "shell", "workspaces", "home.json"),
      JSON.stringify({
        schema_version: WORKSPACE_SCHEMA_VERSION,
        active_desk: "_default",
        desks: {
          _default: {
            label: "Main",
            tabs: [
              tab("/a.md"),
              { kind: "gone_kind", key: "/gone.md" },
              tab("/b.md"),
              tab("/c.md"),
              { kind: "gone_kind", key: "/gone2.md" },
            ],
            selected_tab: "/a.md",
            groups: [
              {
                layout: { tab: "/a.md", stack: ["/a.md", "/gone.md"] },
                focus: "/a.md",
                label: "Dissolves",
              },
              {
                layout: {
                  tab: "/gone2.md",
                  stack: ["/b.md", "/c.md", "/gone2.md"],
                },
                focus: "/gone2.md",
                group_id: "wf:1/s2",
                label: "Survives",
                collapsed: true,
              },
            ],
            detached: [],
          },
        },
      }),
    );
    const read = await store.read("home");
    assert.ok(read.ok && read.value?.ok);
    const readDesk = read.value.layout.desks._default!;
    assert.deepEqual(readDesk.groups, [
      {
        layout: { tab: "/c.md", stack: ["/b.md", "/c.md"] },
        focus: "/c.md",
        group_id: "wf:1/s2",
        label: "Survives",
        collapsed: true,
      },
    ]);
  });
});

test("같은 workspace에 동시에 여러 번 저장해도 파일이 깨지거나 실패하지 않고 마지막 값이 남는다", async () => {
  await withRoot(async (root) => {
    const store = createWorkspaceLayoutStore(root);
    const writes = Array.from({ length: 20 }, (_, index) => {
      const tabs = Array.from(
        { length: (index % 2 === 0 ? 12 : 2) + 1 },
        (_, j) => tab(`/doc-${index}-${j}.md`),
      );
      return store.write("home", {
        active_desk: "_default",
        desks: {
          _default: {
            label: "Main",
            tabs,
            selected_tab: tabs[0]!.key,
            groups: [],
            detached: [],
          },
        },
      });
    });
    const results = await Promise.all(writes);
    assert.ok(results.every((res) => res.ok));
    const read = await store.read("home");
    assert.ok(read.ok && read.value?.ok);
    assert.equal(
      read.value.layout.desks._default?.selected_tab,
      "/doc-19-0.md",
    );
  });
});
