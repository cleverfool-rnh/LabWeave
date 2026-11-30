import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@tauri-apps/plugin-fs", () => ({ stat: vi.fn() }));
import { lastPdfPosition, rememberPdfPosition } from "./PdfLastPosition";

let storage: Map<string, string>;
beforeEach(() => {
  storage = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  });
});

describe("where each PDF was last read", () => {
  it("remembers page and zoom per file and replaces the older record", () => {
    expect(lastPdfPosition("/r/a.pdf")).toBeUndefined();
    rememberPdfPosition("/r/a.pdf", { page: 4, scale: "fit-width" });
    rememberPdfPosition("/r/b.pdf", { page: 2, scale: 1.5 });
    rememberPdfPosition("/r/a.pdf", { page: 9, scale: 1.25 });
    expect(lastPdfPosition("/r/a.pdf")).toEqual({ page: 9, scale: 1.25 });
    expect(lastPdfPosition("/r/./b.pdf")).toEqual({ page: 2, scale: 1.5 });
    expect(JSON.parse(storage.get("labweave.pdfPositions")!)).toHaveLength(2);
  });

  it("treats Windows paths as the same file whatever their case and slashes", () => {
    rememberPdfPosition("C:\\Papers\\A.pdf", { page: 3, scale: 1 });
    expect(lastPdfPosition("c:/papers/a.pdf")).toEqual({ page: 3, scale: 1 });
  });

  it("keeps only the most recently read files", () => {
    for (let index = 0; index < 305; index++) rememberPdfPosition(`/r/${index}.pdf`, { page: 2, scale: 1 });
    expect(lastPdfPosition("/r/0.pdf")).toBeUndefined();
    expect(lastPdfPosition("/r/5.pdf")).toEqual({ page: 2, scale: 1 });
    expect(lastPdfPosition("/r/304.pdf")).toEqual({ page: 2, scale: 1 });
  });

  it("ignores a damaged record instead of failing to open the PDF", () => {
    storage.set("labweave.pdfPositions", "{broken");
    expect(lastPdfPosition("/r/a.pdf")).toBeUndefined();
    storage.set("labweave.pdfPositions", JSON.stringify([["/r/a.pdf", 0, 1], ["/r/b.pdf", 2], "x"]));
    expect(lastPdfPosition("/r/a.pdf")).toBeUndefined();
    rememberPdfPosition("/r/a.pdf", { page: 6, scale: "fit-page" });
    expect(JSON.parse(storage.get("labweave.pdfPositions")!)).toEqual([["/r/a.pdf", 6, "fit-page"]]);
  });

  it("does nothing where there is no local storage", () => {
    vi.stubGlobal("localStorage", undefined);
    rememberPdfPosition("/r/a.pdf", { page: 6, scale: 1 });
    expect(lastPdfPosition("/r/a.pdf")).toBeUndefined();
  });
});
