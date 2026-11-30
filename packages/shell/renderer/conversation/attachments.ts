// 보낼 말에 붙이는 이미지 첨부. 이미지는 올린 blob을 image block으로 싣고, OS 파일은 글 속 file 칩(언급)이 된다.

export interface Attachment {
  readonly kind: "image";
  readonly name: string;
  readonly image: Blob;
  /** 미리 보기 blob 주소. 이 창 안에서 첨부 하나를 가리키는 key이기도 하다. */
  readonly url: string;
}

// image.read가 여는 형식과 크기.
const IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * 끌어 놓거나 붙여 넣거나 고른 OS 파일을 이미지 첨부와 파일 경로 목록으로 가른다.
 * 이미지는 바이트로 싣고, 그 밖은 글 속 file 칩이 될 절대 경로 목록으로 돌려준다.
 * 경로를 모르거나 너무 큰 이미지는 `skipped`로 센다.
 */
export function attachmentsOf(
  files: readonly File[],
  pathOf: (file: File) => string | null,
  urlOf: (image: Blob) => string,
): { attachments: Attachment[]; files: { path: string }[]; skipped: number } {
  const attachments: Attachment[] = [];
  const filePaths: { path: string }[] = [];
  let skipped = 0;
  for (const file of files) {
    if (IMAGE_TYPES.has(file.type)) {
      if (file.size > MAX_IMAGE_BYTES) skipped += 1;
      else {
        attachments.push({
          kind: "image",
          name: file.name,
          image: file,
          url: urlOf(file),
        });
      }
      continue;
    }
    const path = pathOf(file);
    if (path === null) skipped += 1;
    else filePaths.push({ path });
  }
  return { attachments, files: filePaths, skipped };
}

const FILE_URI = "file://";

/** `file://` URI가 가리키는 경로. 파일 URI가 아니면 null이다. */
export function pathOfUri(uri: string): string | null {
  return uri.startsWith(FILE_URI) ? uri.slice(FILE_URI.length) : null;
}

/** 보낼 이미지 목록에 새 이미지를 더한다. */
export function withAttachments(
  current: readonly Attachment[],
  added: readonly Attachment[],
): Attachment[] {
  return [...current, ...added];
}
