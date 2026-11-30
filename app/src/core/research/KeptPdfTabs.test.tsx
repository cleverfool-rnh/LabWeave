// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./PdfDocument", () => ({ openPdfDocument: vi.fn() }));
vi.mock("@tauri-apps/plugin-fs", () => ({ stat: vi.fn(), exists: vi.fn(), readFile: vi.fn(), writeFile: vi.fn() }));
vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));
vi.mock("@/core/research/ResearchFolder", () => ({
  ResearchFolder: { ensureRootRegistered: vi.fn(), isInside: () => true },
  notifyResearchFilesChanged: vi.fn(),
}));
vi.mock("@/core/service/Settings", () => ({ Settings: {} }));
vi.mock("@/core/service/Telemetry", () => ({ Telemetry: {} }));
vi.mock("@/components/ui/dialog", () => ({ Dialog: { buttons: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("i18next", () => ({ default: { t: (key: string) => key } }));
import type { Tab } from "@/core/Tab";
import { DocumentTab } from "./DocumentTab";
import { KeptPdfTabs, pdfTabsToKeep } from "./KeptPdfTabs";

/** 假的阅读器：记着自己被点了几下，重新加载就会归零 */
function reader(tab: DocumentTab) {
  const Reader = () => {
    const [clicks, setClicks] = useState(0);
    return (
      <button data-reader={tab.title} onClick={() => setClicks(clicks + 1)}>
        {clicks}
      </button>
    );
  };
  vi.spyOn(tab, "getComponent").mockReturnValue(Reader);
  return tab;
}
const pdf = (name: string) => reader(new DocumentTab(`/r/${name}.pdf`, "pdf"));

let root: Root;
let container: HTMLDivElement;
let group = 0;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  group++;
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PDF tabs kept open behind the shown tab", () => {
  it("hides a PDF instead of closing it, so coming back needs no reload", async () => {
    const [a, b] = [pdf("a"), pdf("b")];
    const note = new DocumentTab("/r/n.md", "markdown");
    const tabs: Tab[] = [a, b, note];
    const show = (activeTab: Tab) =>
      act(async () => root.render(<KeptPdfTabs groupId={`g${group}`} tabs={tabs} activeTab={activeTab} />));
    const readerOf = (name: string) => container.querySelector<HTMLButtonElement>(`[data-reader="${name}.pdf"]`);

    await show(a);
    expect(readerOf("b")).toBeNull();
    await act(async () => readerOf("a")!.click());
    const mounted = readerOf("a")!;

    await show(b);
    expect(readerOf("a")).toBe(mounted);
    expect(mounted.parentElement!.style.visibility).toBe("hidden");
    expect(mounted.parentElement!.hasAttribute("inert")).toBe(true);
    expect(readerOf("b")!.parentElement!.style.visibility).toBe("");
    expect(readerOf("b")!.parentElement!.hasAttribute("inert")).toBe(false);

    // 切到笔记：两个 PDF 都藏着，都还在
    await show(note);
    expect([...container.children].map((child) => (child as HTMLElement).style.visibility)).toEqual([
      "hidden",
      "hidden",
    ]);

    await show(a);
    expect(readerOf("a")).toBe(mounted);
    expect(mounted.textContent).toBe("1");
    expect(mounted.parentElement!.style.visibility).toBe("");
  });

  it("keeps the five most recently shown PDFs and drops closed ones", () => {
    const tabs = ["a", "b", "c", "d", "e", "f", "g"].map(pdf);
    const id = `g${group}`;
    const kept = (activeTab: Tab | undefined, open: Tab[] = tabs) =>
      pdfTabsToKeep(id, open, activeTab)
        .map((tab) => tab.title[0])
        .sort()
        .join("");
    expect(kept(undefined)).toBe("");
    for (const tab of tabs.slice(0, 5)) kept(tab);
    expect(kept(tabs[5])).toBe("bcdef");
    // 回头看 b，它变成最近看的；再开 g 时丢掉的是最久没看的 c
    kept(tabs[1]);
    expect(kept(tabs[6])).toBe("bdefg");
    // 关掉 g 以后不再留它；另一个分组不受影响
    expect(kept(tabs[1], tabs.slice(0, 6))).toBe("bdef");
    expect(pdfTabsToKeep(`${id}-other`, tabs, tabs[0])).toEqual([tabs[0]]);
  });

  it("keeps the kept readers in a fixed order so none of them is moved in the page", () => {
    const tabs = ["a", "b", "c"].map(pdf);
    const id = `g${group}`;
    const first = pdfTabsToKeep(id, tabs, tabs[2]);
    pdfTabsToKeep(id, tabs, tabs[0]);
    const order = pdfTabsToKeep(id, tabs, tabs[1]).map((tab) => tab.id);
    expect(pdfTabsToKeep(id, [...tabs].reverse(), tabs[2]).map((tab) => tab.id)).toEqual(order);
    expect(order).toContain(first[0].id);
  });
});
