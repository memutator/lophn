// theme의 창 바탕 그림(`shape.wallpaper.image`)을 `<data root>/themes/`에서 읽어 data URL로 준다. shell 화면의 CSP는
// data: 그림만 받고, file 이름은 경로 구분자가 없는 이름만 받아 폴더 밖을 읽지 않는다. 그림은 CSS 변수 하나에 통째로
// 들어가므로 창 바탕을 그리는 shell 문서에만 넣는다(앱 화면과 artifact에는 넣지 않는다).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import type { WallpaperImages } from "../../../../design/appearance.ts";
import { isImageFile } from "../../../../design/themes.ts";

export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024;

const MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

/** 폴더 안 그림 file을 data URL로. 설정이 바뀔 때마다 다시 부르므로 file의 크기와 시각이 같으면 다시 읽지 않는다. */
export function wallpaperImages(folder: string): WallpaperImages {
  const cache = new Map<string, { stamp: string; url: string }>();
  return (file) => {
    if (!isImageFile(file)) return undefined;
    const mime = MIME[file.slice(file.lastIndexOf(".") + 1).toLowerCase()];
    if (mime === undefined) return undefined;
    const path = join(folder, file);
    try {
      const info = statSync(path);
      if (!info.isFile() || info.size > MAX_WALLPAPER_BYTES) return undefined;
      const stamp = `${info.mtimeMs}:${info.size}`;
      const hit = cache.get(file);
      if (hit?.stamp === stamp) return hit.url;
      const url = `data:${mime};base64,${readFileSync(path).toString("base64")}`;
      cache.set(file, { stamp, url });
      return url;
    } catch {
      return undefined;
    }
  };
}
