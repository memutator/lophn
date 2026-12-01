// theme의 창 바탕과 texture 그림을 shell 문서가 읽는 주소로 준다. 그림은 CSS 글에 넣지 않는다:
// Chromium은 2 MiB를 넘는 CSS 변수 값을 버려, data URL로 넣으면 원본 약 1.5 MB부터 바탕이 통째로 사라졌다.
// 주소는 `lophn-shell://desktop/themes/<file>?v=<시각>-<크기>`이고 shell protocol이 themes 폴더에서 내준다.
// mtime을 유지한 채 덮어쓰는 경우에도 ctime이 바뀌어 Chromium의 옛 그림 cache를 건너뛴다.
import { type FSWatcher, lstatSync, watch } from "node:fs";
import { basename, dirname, join } from "node:path";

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
      if (!lstatSync(folder).isDirectory()) return undefined;
      const info = lstatSync(join(folder, file), { bigint: true });
      if (!info.isFile() || info.size > MAX_WALLPAPER_BYTES) return undefined;
      const stamp = `${info.ctimeNs}-${info.size}`;
      return `lophn-shell://desktop/themes/${encodeURIComponent(file)}?v=${stamp}`;
    } catch {
      return undefined;
    }
  };
}

/** core가 theme JSON의 변화를 알린다. 그림만 바뀐 신호는 shell이 따로 받는다. */
export function watchWallpaperImages(
  folder: string,
  changed: () => void,
): () => void {
  const folderName = basename(folder);
  let images: FSWatcher | undefined;
  let parent: FSWatcher | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;

  const refreshSoon = () => {
    clearTimeout(pending);
    pending = setTimeout(changed, 100);
    pending.unref();
  };
  const watchImages = () => {
    images?.close();
    images = undefined;
    try {
      if (!lstatSync(folder).isDirectory()) return;
      const events = watch(folder, { persistent: false }, (_event, file) => {
        if (file === null || isImageFile(file)) refreshSoon();
      });
      events.on("error", () => events.close());
      images = events;
    } catch {
      // core가 folder를 만들면 부모 감시가 새 directory에 붙는다.
    }
  };
  try {
    parent = watch(dirname(folder), { persistent: false }, (_event, file) => {
      if (file !== null && file !== folderName) return;
      watchImages();
      refreshSoon();
    });
    parent.on("error", () => parent?.close());
  } catch {
    // 이미지 감시가 없어도 설정을 바꾸면 저장된 그림을 다시 읽는다.
  }
  watchImages();
  refreshSoon();
  return () => {
    parent?.close();
    images?.close();
    clearTimeout(pending);
  };
}
