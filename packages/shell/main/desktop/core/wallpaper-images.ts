// theme의 창 바탕 그림(`shape.wallpaper.image`)을 shell 문서가 읽는 주소로 준다. 그림은 CSS 글에 넣지 않는다:
// Chromium은 2 MiB를 넘는 CSS 변수 값을 버려, data URL로 넣으면 원본 약 1.5 MB부터 바탕이 통째로 사라졌다.
// 주소는 `lophn-shell://desktop/themes/<file>?v=<시각>-<크기>`이고 shell protocol이 themes 폴더에서 내준다.
// `v`는 file이 바뀌면 다른 주소가 되게 해 Chromium의 옛 그림 cache를 쓰지 않게 한다.
import { statSync } from "node:fs";
import { join } from "node:path";

import type { WallpaperImages } from "../../../../design/appearance.ts";
import { isImageFile } from "../../../../design/themes.ts";

export const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024;

export const WALLPAPER_MIME: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
};

export function wallpaperMime(file: string): string | undefined {
  return WALLPAPER_MIME[file.slice(file.lastIndexOf(".") + 1).toLowerCase()];
}

/** 폴더 안 그림 file의 주소. 없거나 그림이 아니거나 크면 undefined다. */
export function wallpaperImages(folder: string): WallpaperImages {
  return (file) => {
    if (!isImageFile(file) || wallpaperMime(file) === undefined) {
      return undefined;
    }
    try {
      const info = statSync(join(folder, file));
      if (!info.isFile() || info.size > MAX_WALLPAPER_BYTES) return undefined;
      const stamp = `${Math.floor(info.mtimeMs)}-${info.size}`;
      return `lophn-shell://desktop/themes/${encodeURIComponent(file)}?v=${stamp}`;
    } catch {
      return undefined;
    }
  };
}
