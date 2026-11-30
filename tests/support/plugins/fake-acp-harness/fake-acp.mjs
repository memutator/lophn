// ACP stdio server that answers from ./recording.jsonl. For trying the plugin harness path by hand; the tests replay the same recording
// through a fake spawn. Each request gets the recorded replies that follow the same method's nth request in the recording
// (notifications included, ids rewritten to ours); a method the recording never sent gets an empty result.
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const recording = readFileSync(new URL("./recording.jsonl", import.meta.url), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .filter((entry) => entry.kind === "send" || entry.kind === "recv");

const counts = new Map();
const write = (frame) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`);

createInterface({ input: process.stdin }).on("line", (line) => {
  const request = JSON.parse(line);
  if (request.method === undefined || request.id === undefined) return;
  const nth = counts.get(request.method) ?? 0;
  counts.set(request.method, nth + 1);
  const sends = recording.flatMap((entry, at) =>
    entry.kind === "send" && entry.data.method === request.method ? [at] : [],
  );
  const at = sends[nth];
  if (at === undefined) return write({ id: request.id, result: {} });
  const recordedId = recording[at].data.id;
  for (let next = at + 1; recording[next]?.kind === "recv"; next += 1) {
    const frame = recording[next].data;
    write(frame.id === recordedId ? { ...frame, id: request.id } : frame);
  }
});
