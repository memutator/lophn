import { relative } from "node:path";
import process from "node:process";
import type { TestEvent } from "node:test/reporters";

const SLOW_MS = 10_000;
const REPORT_MS = 15_000;

export default async function reportTestProgress(
  events: AsyncIterable<TestEvent>,
) {
  const active = new Map<string, number>();
  let finished = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    const slow = [...active]
      .filter(([, start]) => now - start >= SLOW_MS)
      .map(
        ([file, start]) =>
          `${relative(process.cwd(), file)} (${seconds(now - start)})`,
      );
    const status = `${finished} files done, ${active.size} running`;
    process.stderr.write(
      `[test] ${status}${slow.length > 0 ? ` | ${slow.join(", ")}` : ""}\n`,
    );
  }, REPORT_MS);
  timer.unref();
  try {
    for await (const event of events) {
      if (event.type !== "test:dequeue" && event.type !== "test:complete")
        continue;
      const { data } = event;
      if (
        data.nesting !== 0 ||
        data.file === undefined ||
        ("entryFile" in data && data.entryFile !== undefined)
      )
        continue;
      if (event.type === "test:dequeue") {
        active.set(data.file, performance.now());
        continue;
      }
      const start = active.get(data.file);
      if (start === undefined) continue;
      active.delete(data.file);
      finished += 1;
      const elapsed = performance.now() - start;
      if (elapsed >= SLOW_MS) {
        process.stderr.write(
          `[test] ${relative(process.cwd(), data.file)} finished in ${seconds(elapsed)}\n`,
        );
      }
    }
  } finally {
    clearInterval(timer);
  }
}

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
