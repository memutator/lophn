import { readFile, realpath, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { err, ok, type Result } from "../../base/mod.ts";
import type { CommandContext } from "./types.ts";

function fail(
  code: "invalid_input" | "not_found",
  message: string,
): Result<never> {
  return err({ code, message });
}

// The tool resolves the image inside the session's existing read scope.
export async function readImageFile(
  path: string,
  ctx: CommandContext,
  maxBytes: number,
): Promise<Result<Buffer>> {
  let real: string;
  if (ctx.resolveRead !== undefined) {
    const allowed = await ctx.resolveRead(path);
    if (!allowed.ok) return allowed;
    real = allowed.value;
  } else {
    try {
      real = await realpath(resolve(ctx.cwd ?? ".", path));
    } catch {
      return fail("not_found", `image not found: ${path}`);
    }
  }
  const info = await stat(real).catch(() => null);
  if (info === null) return fail("not_found", `image not found: ${path}`);
  if (!info.isFile()) return fail("invalid_input", `not a file: ${path}`);
  if (info.size > maxBytes) {
    return fail(
      "invalid_input",
      `image is larger than ${maxBytes} bytes: ${path}`,
    );
  }
  try {
    const bytes = await readFile(real);
    return bytes.length > maxBytes
      ? fail("invalid_input", `image is larger than ${maxBytes} bytes: ${path}`)
      : ok(bytes);
  } catch {
    return fail("not_found", `image could not be read: ${path}`);
  }
}
