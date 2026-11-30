import { readFile } from "node:fs/promises";

const answers = JSON.parse(
  await readFile(new URL("./answers.json", import.meta.url), "utf8"),
);

export default {
  activate(host) {
    host.on("attachment_search", ({ query, limit }) => {
      if (Object.hasOwn(answers.search, query)) {
        const hit = answers.search[query];
        if (Array.isArray(hit?.items)) {
          return { items: hit.items.slice(0, limit) };
        }
        return hit;
      }
      const q = query.trim().toLowerCase();
      const items = (answers.search[""]?.items ?? []).filter(
        (item) =>
          q === "" ||
          item.title.toLowerCase().includes(q) ||
          (item.description ?? "").toLowerCase().includes(q),
      );
      return { items: items.slice(0, limit) };
    });

    host.on("attachment_resolve", ({ id }) => {
      if (Object.hasOwn(answers.resolve, id)) {
        return answers.resolve[id];
      }
      throw new Error(`unknown fake note ${id}`);
    });
  },
};
