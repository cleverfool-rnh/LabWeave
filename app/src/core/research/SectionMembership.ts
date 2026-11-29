import type { Project } from "@/core/Project";
import type { Entity } from "@/core/stage/stageObject/abstract/StageEntity";
import type { Section } from "@/core/stage/stageObject/entity/Section";
import { nudgeEntitiesOutOfOverlap } from "./OverlapResolver";

/** 选中的节点里能「移出分组」的：在某个分组框里，那个分组框没被一起选中，外面也没有锁住的分组框 */
export function selectedEntitiesInSection(project: Project): Entity[] {
  return project.stageManager
    .getSelectedEntities()
    .filter(
      (entity) => entity.parentSection && !entity.parentSection.isSelected && !entity.nearestLockedAncestorSection,
    );
}

/**
 * 把选中的节点从所在的分组框里拿到外面一层，再挪到最近的空位，免得还叠在原来的框上。
 * 分组框空了也留着（和拖小方块缩出去时一样），不像按住 Alt 拖出去那样把空框变成文本节点。
 */
export function moveSelectedOutOfSection(project: Project): boolean {
  const leaving = selectedEntitiesInSection(project);
  if (leaving.length === 0) return false;
  const left = new Set<Section>();
  for (const entity of leaving) {
    const section = entity.parentSection!;
    left.add(section);
    if (section.parentSection) project.sectionInOutManager.attachEntityToSection(entity, section.parentSection);
    else project.sectionInOutManager.entityDropParent(entity, false);
  }
  project.stageManager.updateReferences();
  for (const section of left) {
    for (let current: Section | null = section; current; current = current.parentSection) {
      current.adjustLocationAndSize();
    }
  }
  nudgeEntitiesOutOfOverlap(project, leaving);
  project.historyManager.recordStep();
  return true;
}
