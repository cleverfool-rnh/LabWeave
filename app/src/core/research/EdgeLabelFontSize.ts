import type { Project } from "@/core/Project";
import { ConnectableAssociation } from "@/core/stage/stageObject/abstract/Association";
import { TextNode } from "@/core/stage/stageObject/entity/TextNode";

/**
 * 连线标注的字号，给右键菜单「标注字号」那一行用：档位和能填的范围都和文本节点的「字号」一样。
 * 没写标注的连线不算在内，字号对它没有意义
 */
export function selectedLabeledEdges(project: Project): ConnectableAssociation[] {
  return project.stageManager
    .getSelectedStageObjects()
    .filter(
      (object): object is ConnectableAssociation =>
        object instanceof ConnectableAssociation && object.text.trim() !== "",
    );
}

/** 框里显示的字号：没单独设过的跟着线宽算，可能带小数 */
export function edgeLabelFontSize(edge: ConnectableAssociation): number {
  return Math.round(edge.textFontSize);
}

export function setSelectedEdgeLabelFontSize(project: Project, size: number): void {
  const edges = selectedLabeledEdges(project);
  if (edges.every((edge) => edge.labelFontSize === size)) return;
  for (const edge of edges) edge.labelFontSize = size;
  project.historyManager.recordStep();
}

/** 放大或缩小到常用字号里的下一档；已经在最大（最小）一档的不动 */
export function stepSelectedEdgeLabelFontSize(project: Project, direction: "increase" | "decrease"): void {
  let changed = false;
  for (const edge of selectedLabeledEdges(project)) {
    const current = edge.textFontSize;
    const next =
      direction === "increase"
        ? TextNode.FONT_SIZES.find((size) => size > current)
        : TextNode.FONT_SIZES.filter((size) => size < current).at(-1);
    if (next === undefined) continue;
    edge.labelFontSize = next;
    changed = true;
  }
  if (changed) project.historyManager.recordStep();
}
