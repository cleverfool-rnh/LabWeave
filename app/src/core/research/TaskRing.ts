import type { Project } from "@/core/Project";
import { MouseLocation } from "@/core/service/controlService/MouseLocation";
import { getTextSize } from "@/utils/font";
import { Color, Vector } from "@graphif/data-structures";
import { Rectangle } from "@graphif/shapes";
import i18next from "i18next";
import { toast } from "sonner";
import {
  cardLabel,
  linkedCards,
  loadNodeRecord,
  NODE_RECORD_CHANGED_EVENT,
  sameBoard,
  type NodeRecord,
} from "./NodeRecord";
import { recordErrorText } from "./NodeRecordText";
import { ResearchFolder } from "./ResearchFolder";

/*
 * 画布上的进度环：关联了任务的卡片或分组框，右上角外面悬一粒小徽标（小环加「完成几项 / 共几项」），
 * 看得出这上面挂着几项任务、做完了多少。
 * 数的是「进展记录/进行中.md」里的任务（备注不算）；阶段总结把做完的封存以后，环自然就清了。
 * 另管一件事：鼠标停在「任务」页签的一条上时，把和它无关的卡片压暗。
 */

export interface TaskCount {
  total: number;
  done: number;
}

/** 这块白板（相对项目文件夹的路径）上，每张卡片、每个分组框各关联了几项任务、完成了几项 */
export function countTasks(record: Pick<NodeRecord, "path" | "items">, board: string): Map<string, TaskCount> {
  const counts = new Map<string, TaskCount>();
  for (const item of record.items) {
    if (item.kind !== "task") continue;
    // 同一条里把同一张卡片写了两遍，也只算一项
    const cards = new Set(
      linkedCards(record, item)
        .filter((link) => sameBoard(link.board, board))
        .map((link) => link.card),
    );
    for (const card of cards) {
      const count = counts.get(card) ?? { total: 0, done: 0 };
      count.total += 1;
      if (item.done) count.done += 1;
      counts.set(card, count);
    }
  }
  return counts;
}

/** 徽标上写的数：完成几项 / 一共几项 */
export const taskLabel = (count: TaskCount) => `${count.done}/${count.total}`;

// 下面几个是屏幕像素（缩放 100% 时）。徽标跟着画布缩放，但只在 85%～125% 之间跟：再大再小字就不合适了
const HEIGHT = 20;
const PADDING = 7;
const RING = 5;
const SPACE = 5;
const FONT = 12;
/** 徽标底边离卡片上边线 */
const GAP = 4;
/** 画布坐标：徽标右端离卡片右上角往左这么远，让开角上的详细信息按钮和「本阶段变更」的橙点 */
const INSET = 12;
/** 缩到这个比例以下数字看不清，只留一个小圆环 */
const COMPACT_BELOW = 0.4;
const COMPACT_SIZE = 12;

export interface TaskBadge {
  left: number;
  top: number;
  width: number;
  height: number;
  /** 只有圆环、没有数字 */
  compact: boolean;
  /** 里面的环、字、留白相对 100% 时放大了多少 */
  zoom: number;
}

/**
 * 徽标占的那一块（画布坐标）：悬在卡片上边线上面、靠右，整块在卡片外面，不压边线也不盖内容。
 * 卡片什么颜色它都画在画布的底色上，所以样子不受卡片颜色影响。
 */
export function badgeGeometry(
  rect: { left: number; right: number; top: number },
  scale: number,
  label: string,
): TaskBadge {
  const compact = scale < COMPACT_BELOW;
  const zoom = Math.min(1.25, Math.max(0.85, scale));
  const height = (compact ? COMPACT_SIZE : HEIGHT * zoom) / scale;
  const width =
    (compact ? COMPACT_SIZE : (PADDING * 2 + RING * 2 + SPACE) * zoom + getTextSize(label, FONT * zoom).x) / scale;
  const dot = Math.max(6, 3.5 / scale);
  const right = rect.right - Math.max(INSET, dot + 3 / scale);
  // 卡片比徽标还窄时，从卡片左边起
  return {
    left: Math.max(rect.left, right - width),
    top: rect.top - GAP / scale - height,
    width,
    height,
    compact,
    zoom,
  };
}

export function isInBadge(
  rect: { left: number; right: number; top: number },
  scale: number,
  label: string,
  point: { x: number; y: number },
): boolean {
  const badge = badgeGeometry(rect, scale, label);
  // 徽标不大，周围多给 3 像素好点中
  const slack = 3 / scale;
  return (
    point.x >= badge.left - slack &&
    point.x <= badge.left + badge.width + slack &&
    point.y >= badge.top - slack &&
    point.y <= badge.top + badge.height + slack
  );
}

let current: { root: string; record: NodeRecord | null } | undefined;
/** 每读到一次新的就加一；按白板算好的数靠它知道要不要重算 */
let stamp = 0;
let wantedRoot = "";
let reading = false;
let stale = false;
let listening = false;
let lastError = "";

function reload() {
  if (reading) {
    stale = true;
    return;
  }
  const root = wantedRoot;
  if (!root) return;
  reading = true;
  stale = false;
  loadNodeRecord(root)
    .then((record) => {
      current = { root, record };
      lastError = "";
    })
    .catch((cause) => {
      current = { root, record: null };
      // 切回窗口就会重读一次：同一个毛病只说一遍
      const message = recordErrorText(cause);
      if (message !== lastError) toast.error(message);
      lastError = message;
    })
    .finally(() => {
      stamp += 1;
      reading = false;
      if (stale || wantedRoot !== root) reload();
    });
}

const counted = new WeakMap<Project, { stamp: number; path: string; counts: Map<string, TaskCount> }>();

function countsOf(project: Project): Map<string, TaskCount> | undefined {
  // 历史阶段里看的是当时的白板，不画现在的任务
  if (project.uri.scheme !== "file" || project.tabName) return undefined;
  const root = ResearchFolder.getRoot();
  if (!root) return undefined;
  if (!listening) {
    listening = true;
    window.addEventListener(NODE_RECORD_CHANGED_EVENT, reload);
    // 在 Obsidian 里改了记录文件，切回来要跟上
    window.addEventListener("focus", reload);
  }
  if (wantedRoot !== root) {
    wantedRoot = root;
    reload();
  }
  if (current?.root !== root || !current.record) return undefined;
  const path = project.uri.fsPath;
  let cached = counted.get(project);
  if (!cached || cached.stamp !== stamp || cached.path !== path) {
    cached = {
      stamp,
      path,
      counts: ResearchFolder.isInside(path, root)
        ? countTasks(current.record, ResearchFolder.toRelative(path, root))
        : new Map(),
    };
    counted.set(project, cached);
  }
  return cached.counts.size > 0 ? cached.counts : undefined;
}

interface Ringed {
  id: string;
  label: string;
  rect: Rectangle;
  count: TaskCount;
}

function ringed(project: Project, id: string, count: TaskCount): Ringed | undefined {
  const entity = project.stageManager.get(id);
  if (!entity || !("isHiddenBySectionCollapse" in entity) || entity.isHiddenBySectionCollapse) return undefined;
  return { id, label: cardLabel(entity), rect: entity.collisionBox.getRectangle(), count };
}

/** 这个位置（画布坐标）上有没有进度环。点击、框选、拖动都要先问一句，点在环上的归环管 */
export function findTaskRing(project: Project, location: Vector): Ringed | null {
  const counts = countsOf(project);
  if (!counts) return null;
  const scale = project.camera.currentScale;
  for (const [id, count] of counts) {
    const ring = ringed(project, id, count);
    if (ring && isInBadge(ring.rect, scale, taskLabel(count), location)) return ring;
  }
  return null;
}

/** 点了环：「任务」页签只显示这张卡片的任务 */
export function showTasksOfRing(project: Project, ring: Ringed): void {
  void import("./TaskPanel")
    .then(({ openTaskPanel }) =>
      openTaskPanel({ only: { board: project.uri.fsPath, card: ring.id, label: ring.label || project.title } }),
    )
    .catch((cause) => toast.error(recordErrorText(cause)));
}

let hover: readonly { board: string; card: string }[] = [];

/** 「任务」页签里鼠标停在一条上：给这一条关联的卡片（board 是白板的完整路径）。移开了给 null */
export function setTaskHover(cards: readonly { board: string; card: string }[] | null): void {
  hover = cards ?? [];
}

const childrenOf = (entity: unknown): unknown[] => {
  const children = (entity as { children?: unknown }).children;
  return Array.isArray(children) ? children : [];
};

/** 悬停的那一条关联的卡片；关联的是分组框时，框里的卡片（一层层往里）也算 */
function litCards(project: Project, cards: readonly string[]): Set<string> {
  const lit = new Set<string>();
  const add = (entity: unknown) => {
    const id = (entity as { uuid?: unknown }).uuid;
    if (typeof id !== "string" || lit.has(id)) return;
    lit.add(id);
    childrenOf(entity).forEach(add);
  };
  for (const id of cards) {
    const entity = project.stageManager.get(id);
    if (entity) add(entity);
  }
  return lit;
}

const PROGRESS = new Color(59, 130, 246);
const DONE = new Color(34, 160, 90);
const VEIL_ALPHA = 0.62;
const HINT_FONT_SIZE = 12;

/** 画完卡片以后调 */
export function renderTaskRings(project: Project, view: Rectangle) {
  const scale = project.camera.currentScale;
  const style = project.stageStyleManager.currentStyle;
  const toView = (rect: Rectangle) => project.renderer.transformWorld2View(rect);

  if (hover.length > 0) {
    const lit = litCards(
      project,
      hover.filter(({ board }) => sameBoard(board, project.uri.fsPath)).map(({ card }) => card),
    );
    // 这块白板上一张都没有（关联的是别的白板，或者卡片删了）就不压暗，免得整块白板无缘无故变灰
    if (lit.size > 0) {
      const veil = style.Background.toNewAlpha(VEIL_ALPHA);
      for (const entity of project.stageManager.getEntities()) {
        // 分组框不压：压了会把框里亮着的卡片一起盖住
        if (lit.has(entity.uuid) || childrenOf(entity).length > 0 || entity.isHiddenBySectionCollapse) continue;
        const rect = entity.collisionBox.getRectangle();
        if (!view.isCollideWith(rect)) continue;
        project.shapeRenderer.renderRect(toView(rect.expandFromCenter(2)), veil, Color.Transparent, 0, 12 * scale);
      }
    }
  }

  const counts = countsOf(project);
  if (!counts) return;
  const mouse = project.renderer.transformView2World(MouseLocation.vector());
  let hinted: { ring: Ringed; pill: Rectangle } | undefined;
  for (const [id, count] of counts) {
    const ring = ringed(project, id, count);
    if (!ring) continue;
    const label = taskLabel(count);
    const badge = badgeGeometry(ring.rect, scale, label);
    const box = new Rectangle(new Vector(badge.left, badge.top), new Vector(badge.width, badge.height));
    if (!view.isCollideWith(box)) continue;
    const pill = toView(box);
    const middle = pill.location.y + pill.size.y / 2;
    project.shapeRenderer.renderRect(
      pill,
      style.Background,
      style.StageObjectBorder.toNewAlpha(0.25),
      1,
      pill.size.y / 2,
    );
    const radius = badge.compact ? pill.size.y / 2 - 2.5 : RING * badge.zoom;
    const center = new Vector(
      badge.compact ? pill.location.x + pill.size.x / 2 : pill.location.x + PADDING * badge.zoom + radius,
      middle,
    );
    if (count.done === count.total) {
      // 全部完成：实心的绿点加对勾
      project.shapeRenderer.renderCircle(center, radius, DONE, Color.Transparent, 0);
      const at = (x: number, y: number) => center.add(new Vector(x * radius, y * radius));
      const stroke = Math.max(1.2, radius * 0.26);
      project.curveRenderer.renderSolidLine(at(-0.45, 0.02), at(-0.12, 0.34), style.Background, stroke);
      project.curveRenderer.renderSolidLine(at(-0.12, 0.34), at(0.46, -0.3), style.Background, stroke);
    } else {
      const width = Math.max(1.5, radius * 0.36);
      project.shapeRenderer.renderArc(
        center,
        radius - width / 2,
        0,
        Math.PI * 2,
        style.StageObjectBorder.toNewAlpha(0.3),
        width,
      );
      if (count.done > 0) {
        // 从正上方起，顺时针走
        const start = -Math.PI / 2;
        project.shapeRenderer.renderArc(
          center,
          radius - width / 2,
          start,
          start + (Math.PI * 2 * count.done) / count.total,
          PROGRESS,
          width,
        );
      }
    }
    if (!badge.compact) {
      const fontSize = FONT * badge.zoom;
      project.textRenderer.renderText(
        label,
        new Vector(center.x + radius + SPACE * badge.zoom, middle - getTextSize(label, fontSize).y / 2),
        fontSize,
        style.StageObjectBorder.toNewAlpha(0.72),
      );
    }
    if (isInBadge(ring.rect, scale, label, mouse)) hinted = { ring, pill };
  }

  if (hinted) {
    const { done, total } = hinted.ring.count;
    const text = i18next.t(done === total ? "nodeRecord.tasks.ringDone" : "nodeRecord.tasks.ringOpen", {
      ns: "research",
      open: total - done,
      total,
    });
    const size = getTextSize(text, HINT_FONT_SIZE);
    const padding = new Vector(8, 4);
    const { pill } = hinted;
    const corner = new Vector(
      pill.location.x + pill.size.x / 2 - size.x / 2 - padding.x,
      pill.location.y - 6 - size.y - padding.y * 2,
    );
    project.shapeRenderer.renderRect(
      new Rectangle(corner, size.add(padding.multiply(2))),
      style.Background,
      style.StageObjectBorder.toNewAlpha(0.3),
      1,
      6,
    );
    project.textRenderer.renderText(text, corner.add(padding), HINT_FONT_SIZE, style.StageObjectBorder);
  }
}
