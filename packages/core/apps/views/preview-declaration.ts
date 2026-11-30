import { readFile } from "node:fs/promises";
import { err, ok, type Result } from "../../../base/mod.ts";
import type { AppDeclaration } from "../../../protocol/apps/declaration/mod.ts";
import { validateDeclaration } from "../declaration/mod.ts";
import { bundleCopyPath, DECLARATION_COPY_NAME } from "../releases/mod.ts";

export async function readPreviewViewDeclaration(
  root: string,
  app: string,
  bundleHash: string,
): Promise<Result<AppDeclaration>> {
  const copy = bundleCopyPath(root, app, bundleHash);
  if (!copy.ok) return copy;
  let raw: unknown;
  try {
    raw = JSON.parse(
      await readFile(`${copy.value}/${DECLARATION_COPY_NAME}`, "utf8"),
    );
  } catch {
    return err({
      code: "unavailable",
      message: "preview declaration is not available",
    });
  }
  const parsed = validateDeclaration(raw, { app, sealed: true });
  return parsed.ok
    ? ok(parsed.value)
    : err({ code: "unavailable", message: parsed.error.message });
}
