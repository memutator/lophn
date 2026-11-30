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
