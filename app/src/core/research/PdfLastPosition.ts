import { documentKey } from "./DocumentFile";

export interface PdfLocation {
  page: number;
  scale: string | number;
}

const KEY = "labweave.pdfPositions";
/** 只记最近读过的这么多篇，更早的自动丢掉 */
const LIMIT = 300;
type Entry = [path: string, page: number, scale: string | number];

function entries(): Entry[] {
  const saved = globalThis.localStorage?.getItem(KEY);
  if (!saved) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(saved);
  } catch {
    // 这份记录只是方便，坏了就当没记过：不能因为它打不开 PDF
    return [];
  }
  return Array.isArray(parsed)
    ? parsed.filter(
        (entry): entry is Entry =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          Number.isSafeInteger(entry[1]) &&
          entry[1] >= 1 &&
          (typeof entry[2] === "string" || (typeof entry[2] === "number" && Number.isFinite(entry[2]))),
      )
    : [];
}

/** 这篇 PDF 上次读到的页码和缩放；没读过就没有 */
export function lastPdfPosition(path: string): PdfLocation | undefined {
  const key = documentKey(path);
  const found = entries().find((entry) => entry[0] === key);
  return found && { page: found[1], scale: found[2] };
}

/** 记下这篇 PDF 现在读到哪：翻页、缩放、从白板卡片跳过来时都会记 */
export function rememberPdfPosition(path: string, location: PdfLocation): void {
  const key = documentKey(path);
  const rest = entries().filter((entry) => entry[0] !== key);
  globalThis.localStorage?.setItem(
    KEY,
    JSON.stringify([[key, location.page, location.scale], ...rest].slice(0, LIMIT)),
  );
}
