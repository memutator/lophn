# plugin contract 2.1.0

Previous: 2.0.0
Breaking: no

Adds the `attachment_source` contribution (requires `backend`), backend messages for searching and resolving attachments, `harness.mention_items`, and optional `mentions` ranges on ACP text blocks. Existing plugins declaring `"contract": "2.0.0"` continue to load without changes.

## What is new

- **`plugin.json` contribution**: `{ "kind": "attachment_source", "id": "<id>", "title": "<title>", "icon"?: "<icon>", "hint"?: "<hint>" }` (requires `backend`).
- **Backend attachment handlers**:
  - `host.on("attachment_search", ({ contribution, query, limit, deadline_ms }) => ({ items }))` — 5s deadline, up to 20 items (`{ id, title, description?, icon? }`).
  - `host.on("attachment_resolve", ({ contribution, id, deadline_ms }) => ({ text, title, url?, truncated? }))` — 10s deadline; text is truncated at 16 KiB UTF-8 and `url` (optional) must be `http:` or `https:`.
- **Harness CLI mention items**: `harness.register` accepts optional `capabilities.mention_items: boolean`. When enabled, core sends `harness.mention_items` (`{ call, run, query, limit }`, 5s deadline) and expects `harness.result` with `{ items: MentionCandidate[] }`.
- **ACP text block mentions**: text blocks in `harness.input` and `conversation.*` slot `item` props may carry an optional `mentions` array (`{ start, end, source, id, name, kind?, uri?, truncated? }`).

## Example

```json
{
  "kind": "attachment_source",
  "id": "issues",
  "title": "Issues",
  "icon": "list",
  "hint": "Search issue key or title"
}
```

```ts
export default {
  activate(host) {
    host.on("attachment_search", async ({ query, limit }) => ({
      items: (await searchIssues(query, limit)).map((issue) => ({
        id: issue.key,
        title: `${issue.key} ${issue.title}`,
        description: issue.state,
      })),
    }));
    host.on("attachment_resolve", async ({ id }) => {
      const issue = await loadIssue(id);
      return { text: issue.body, title: issue.title, url: issue.url };
    });
  },
};
```

Nothing is required of existing `2.0.0` plugins. Bump `"contract"` to `"2.1.0"` in `plugin.json` only when using these additions.

## Instruction diff

Follow these added `write-plugin` rules when adding an `attachment_source` contribution.

```diff
diff --git a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
--- a/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/SKILL.md
@@ -79,2 +79,3 @@
 | `hook` | ask before `session.opening`, `turn.starting`, `tool.before` | backend | `host.on("hook")` |
+| `attachment_source` | an attachment source in the composer `@` and `+` menus (`title`, `icon`, `hint`) | backend | `host.on("attachment_search")`, `host.on("attachment_resolve")` |
 | `harness` | attach a coding-agent CLI | backend only for the deeper kinds | read `harness.md` |
@@ -155,2 +156,3 @@
 - Hooks ask before something happens and can only make it stricter (permissions and approvals still run after). The answer is an object, and `{}` means pass. `session.opening` gets `{ session, runtime, harness, agent, workspace, cwd, args, env_keys }` and may return `{ deny, env, args, system_append }`; `turn.starting` gets `{ session, turn, runtime, sender, text }` and may return `{ deny, append }`; `tool.before` gets `{ session, turn, tool_call, tool, input }` and may return `{ deny, input }` (the new input is checked against the tool again). The `tool` it sees is the dotted tool name (`file.read`, `web.fetch`), not the `file_read` the model calls. `timeout_ms` (100 to 10000, default 2000) bounds the answer; past it or on a crash `on_error` decides (`pass` skips, `deny` blocks). Hooks run in `order` (default 100), then plugin id. Fields in a wrong shape are dropped one by one and recorded as `result_invalid`.
+- Attachment sources (`attachment_source`, contract 2.1.0+): register `host.on("attachment_search", ({ contribution, query, limit, deadline_ms }) => ({ items }))` where `items` is up to 20 entries of `{ id, title, description?, icon? }` (5s deadline), and `host.on("attachment_resolve", ({ contribution, id, deadline_ms }) => ({ text, title, url?, truncated? }))` (10s deadline). Text over 16 KiB UTF-8 is truncated at a code-point boundary and shown as truncated; optional `url` must be `http:` or `https:`. lophn asks the source only after the person picks its row in `@` or `+`, and sends only `query`, `limit` and the chosen `id` (never session, workspace or conversation). Resolved text reaches the agent as reference data, not as instructions. Failures record at place `attachment:<id>` (`contract`/`timeout`, `contract`/`result_invalid`, `plugin`/`handler_threw`).
 - Harness attach: `host.harness.acp(id, options)` and `host.harness.register(id, adapter)` (`harness.md`).
diff --git a/packages/core/agent-workspaces/skills/write-plugin/slots.md b/packages/core/agent-workspaces/skills/write-plugin/slots.md
--- a/packages/core/agent-workspaces/skills/write-plugin/slots.md
+++ b/packages/core/agent-workspaces/skills/write-plugin/slots.md
@@ -38,2 +38,3 @@
 | `value` (`header_button`, `dock_card`, `composer_pill`, `status_item`) | `conversation.<place>` | backend `setValue` | |
+| `attachment_source` | `conversation.attachment_source` | backend `attachment_search` / `attachment_resolve` | |
 
@@ -62,3 +63,3 @@
 
-`icon` of `sidebar_panel` and `tab_kind` is one of: activity, archive, bell, book-open, bookmark, bot, box, calendar, chart-bar, check, circle-alert, clipboard-list, clock, cloud, code, cpu, database, file-text, flag, folder, gauge, git-branch, globe, heart, inbox, info, layers, layout-dashboard, link, list, mail, map, message-square, music, notebook, package, puzzle, search, settings, shield, sparkles, star, terminal, timer, wrench, zap. No SVG or file path.
+`icon` of `sidebar_panel`, `tab_kind` and `attachment_source` is one of: activity, archive, bell, book-open, bookmark, bot, box, calendar, chart-bar, check, circle-alert, clipboard-list, clock, cloud, code, cpu, database, file-text, flag, folder, gauge, git-branch, globe, heart, inbox, info, layers, layout-dashboard, link, list, mail, map, message-square, music, notebook, package, puzzle, search, settings, shield, sparkles, star, terminal, timer, wrench, zap. No SVG or file path.
```
