// agy의 generative UI skill이 허용하는 Tailwind URL 하나. widget과 agy 대화 폴더의 file artifact는 이 URL로 Tailwind를 부르고,
// lophn은 바깥에 나가지 않고 판을 고정해 품은 같은 file로 답한다(`artifact.md` 지키는 것 5). 이 URL이 packages 안에서 이 한 곳이다.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const TAILWIND_URL =
  "https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js";

/** renderer build가 `@tailwindcss/browser`의 browser build file을 renderer dist에 복사하는 자리(`renderer/build.ts`). */
export const TAILWIND_DIST = join("harness-widget", "tailwindcss.min.js");

export const TAILWIND_TYPE = "text/javascript; charset=utf-8";

/** 품은 file을 읽는 길. 없으면 null이고 그 요청은 404다. */
export function tailwindFile(
  rendererDist: () => string,
): () => Promise<Uint8Array<ArrayBuffer> | null> {
  return async () => {
    try {
      return new Uint8Array(
        await readFile(join(rendererDist(), TAILWIND_DIST)),
      );
    } catch {
      return null;
    }
  };
}
