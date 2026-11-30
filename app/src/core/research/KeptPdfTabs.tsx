import type { Tab } from "@/core/Tab";
import { createElement, type CSSProperties } from "react";
import { DocumentTab } from "./DocumentTab";

/** 每个分组最多留这么多个 PDF 在后台；再多就把最久没看的那个关掉，回来时重新加载 */
const KEEP = 5;
/** 各分组最近显示过的 PDF 标签，最近的在前 */
const recentByGroup = new Map<string, string[]>();

export const isPdfTab = (tab: Tab | undefined): tab is DocumentTab => tab instanceof DocumentTab && tab.kind === "pdf";

/** 这个分组里要保持打开的 PDF：正在看的那个，加上最近看过的几个。顺序固定，免得挪动页面元素丢了滚动位置 */
export function pdfTabsToKeep(groupId: string, tabs: Tab[], activeTab: Tab | undefined): DocumentTab[] {
  const pdfs = tabs.filter(isPdfTab);
  let recent = (recentByGroup.get(groupId) ?? []).filter((id) => pdfs.some((tab) => tab.id === id));
  if (isPdfTab(activeTab) && pdfs.includes(activeTab))
    recent = [activeTab.id, ...recent.filter((id) => id !== activeTab.id)];
  recent = recent.slice(0, KEEP);
  recentByGroup.set(groupId, recent);
  return pdfs.filter((tab) => recent.includes(tab.id)).sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * 切到别的标签时，PDF 不关掉，只是藏起来：切回来还在原来那一页、原来的缩放，不用重新加载。
 * 藏起来的仍然占着原来的大小（不然阅读器会按 0 宽重排，位置就丢了），但点不到、也拿不到键盘焦点。
 */
export function KeptPdfTabs({
  groupId,
  tabs,
  activeTab,
  className,
  style,
}: {
  groupId: string;
  tabs: Tab[];
  activeTab: Tab | undefined;
  className?: string;
  style?: CSSProperties;
}) {
  return pdfTabsToKeep(groupId, tabs, activeTab).map((tab) => (
    <div
      key={tab.id}
      data-pg-kept-pdf={tab.id}
      className={className}
      style={{ ...style, visibility: tab === activeTab ? undefined : "hidden" }}
      inert={tab !== activeTab}
    >
      {createElement(tab.getComponent())}
    </div>
  ));
}
