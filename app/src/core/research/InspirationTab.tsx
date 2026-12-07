import { Tab } from "@/core/Tab";
import { TabWorkspace } from "@/core/TabWorkspace";
import { store, tabsAtom } from "@/state";
import i18next from "i18next";
import { Lightbulb } from "lucide-react";
import { lazy, Suspense } from "react";
import { URI } from "vscode-uri";

const InspirationPage = lazy(() => import("./InspirationPanel"));

/** 灵感库页：和文献库一样，整个程序只开一个，放在中间的主区域 */
export class InspirationTab extends Tab {
  // 带 uri 才算「资源标签」，和白板、文档一样开在中间的主区域，不会被塞进当前选中的侧栏
  readonly uri = URI.parse("labweave:inspiration");
  private readonly component = () => (
    <Suspense fallback={null}>
      <InspirationPage />
    </Suspense>
  );

  constructor() {
    super({});
    this.closeOnEscape = false;
  }

  override get title() {
    return i18next.t("inspiration.title", { ns: "research" });
  }
  override get icon() {
    return Lightbulb;
  }
  getComponent() {
    return this.component;
  }
}

export function openInspirationTab() {
  const existing = store.get(tabsAtom).find((tab) => tab instanceof InspirationTab && !tab.closing);
  if (existing) TabWorkspace.focus(existing.id);
  else TabWorkspace.open(new InspirationTab());
}
