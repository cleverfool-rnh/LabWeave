// @vitest-environment jsdom
import { Vector } from "@graphif/data-structures";
import { Rectangle } from "@graphif/shapes";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  root: "/research",
  markdown: undefined as string | undefined,
  mouse: { x: -9999, y: -9999 },
  openTaskPanel: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock("@/core/service/Settings", () => ({ Settings: {} }));
vi.mock("sonner", () => ({ toast: { error: mocks.toastError } }));
vi.mock("i18next", () => ({
  default: {
    exists: () => false,
    t: (key: string, options: { open: number; total: number }) => `${key}:${options.open}/${options.total}`,
  },
}));
vi.mock("@/utils/font", async () => {
  const { Vector: Point } = await import("@graphif/data-structures");
  return { getTextSize: (text: string) => new Point(text.length * 6, 14) };
});
vi.mock("@/core/service/controlService/MouseLocation", async () => {
  const { Vector: Point } = await import("@graphif/data-structures");
  return { MouseLocation: { vector: () => new Point(mocks.mouse.x, mocks.mouse.y) } };
});
vi.mock("./ResearchFolder", () => ({
  ResearchFolder: {
    getRoot: () => mocks.root,
    isInside: (path: string, root: string) => path.startsWith(`${root}/`),
    toRelative: (path: string, root: string) => path.slice(root.length + 1),
  },
}));
vi.mock("./TaskPanel", () => ({ openTaskPanel: mocks.openTaskPanel }));
// 记录文件不走真的磁盘：读的时候给上面这份文字
vi.mock("./NodeRecord", async (original) => {
  const actual = await original<typeof import("./NodeRecord")>();
  return {
    ...actual,
    loadNodeRecord: async () =>
      mocks.markdown === undefined
        ? null
        : actual.parseNodeRecord({
            name: actual.CURRENT_RECORD,
            path: actual.recordPath(actual.CURRENT_RECORD),
            revision: "",
            markdown: mocks.markdown,
          }),
  };
});

import { CURRENT_RECORD, NODE_RECORD_CHANGED_EVENT, parseNodeRecord, recordPath } from "./NodeRecord";
import {
  badgeGeometry,
  countTasks,
  findTaskRing,
  isInBadge,
  renderTaskRings,
  setTaskHover,
  showTasksOfRing,
} from "./TaskRing";

const markdown = (lines: string[]) => ["# 进展记录 · 进行中", "", ...lines, ""].join("\n");
const record = (lines: string[]) =>
  parseNodeRecord({
    name: CURRENT_RECORD,
    path: recordPath(CURRENT_RECORD),
    revision: "",
    markdown: markdown(lines),
  });

describe("counting the tasks linked to each card", () => {
  it("counts open and completed tasks per card on this board, and leaves notes out", () => {
    const counts = countTasks(
      record([
        "## 任务",
        "",
        "- [ ] 重跑两组对比 [纹理分支](../白板.prg#node=c1)",
        "- [x] 整理误判样例 [纹理分支](../白板.prg#node=c1)",
        "- [x] 画示意图 [分组框](../白板.prg#node=s1)",
        "- [ ] 没关联卡片的任务",
        "",
        "## 备注",
        "",
        "- 组会意见 [纹理分支](../白板.prg#node=c1)",
      ]),
      "白板.prg",
    );
    expect([...counts]).toEqual([
      ["c1", { total: 2, done: 1 }],
      ["s1", { total: 1, done: 1 }],
    ]);
  });

  it("counts one task on every card it is linked to, once per card", () => {
    const counts = countTasks(
      record([
        "## 任务",
        "",
        "- [ ] 两张卡片都要改 [甲](../白板.prg#node=c1) [乙](../白板.prg#node=c2) [又是甲](../白板.prg#node=c1)",
      ]),
      "白板.prg",
    );
    expect([...counts]).toEqual([
      ["c1", { total: 1, done: 0 }],
      ["c2", { total: 1, done: 0 }],
    ]);
  });

  it("ignores tasks linked to another board, to the board as a whole, or to a paper", () => {
    const tasks = record([
      "## 任务",
      "",
      "- [ ] 别的白板上的 [卡片](../子目录/另一块.prg#node=c1)",
      "- [ ] 整块白板 [白板](../白板.prg)",
      "- [ ] 论文里的 [第 3 页](../论文/综述.pdf#page=3)",
    ]);
    expect(countTasks(tasks, "白板.prg").size).toBe(0);
    // 白板的路径在 Windows 上可能是反斜杠、大小写不同
    expect([...countTasks(tasks, "子目录\\另一块.PRG")]).toEqual([["c1", { total: 1, done: 0 }]]);
  });

  it("still counts a task whose card was deleted: there is simply no card to draw it on", () => {
    const counts = countTasks(
      record(["## 任务", "", "- [ ] 卡片已经删了 [旧卡片](../白板.prg#node=gone)"]),
      "白板.prg",
    );
    expect(counts.get("gone")).toEqual({ total: 1, done: 0 });
  });

  it("reads an older four-section record the same way", () => {
    const counts = countTasks(
      record([
        "## 进展",
        "- 跑通了基线 [基线](../白板.prg#node=c1)",
        "## 待办",
        "- [ ] 换损失函数 [基线](../白板.prg#node=c1)",
      ]),
      "白板.prg",
    );
    expect(counts.get("c1")).toEqual({ total: 2, done: 1 });
  });
});

describe("where the badge sits", () => {
  const card = { left: 100, right: 300, top: 50 };

  it("hangs above the top edge near the right corner, wholly outside the card", () => {
    // 假的量字函数：一个字 6 宽。「1/2」18 宽，加两边留白、环、间隔共 47
    const badge = badgeGeometry(card, 1, "1/2");
    expect(badge).toEqual({ left: 241, top: 26, width: 47, height: 20, compact: false, zoom: 1 });
    expect(badge.top + badge.height).toBeLessThan(card.top);
    // 详细信息按钮从右上角往左 10 开始，橙点半径 6
    expect(badge.left + badge.width).toBeLessThan(card.right - 10);
  });

  it("grows with the number it shows", () => {
    expect(badgeGeometry(card, 1, "10/12").width).toBe(47 + 12);
    expect(badgeGeometry(card, 1, "10/12").left).toBe(241 - 12);
  });

  it("follows the zoom only within a readable range", () => {
    const near = badgeGeometry(card, 3, "1/2");
    expect(near.zoom).toBe(1.25);
    expect(near.height * 3).toBeCloseTo(25);
    const far = badgeGeometry(card, 0.5, "1/2");
    expect(far.zoom).toBe(0.85);
    expect(far.height * 0.5).toBeCloseTo(17);
  });

  it("shrinks to a bare ring when zoomed far out, and moves left so it does not cover the change dot", () => {
    const scale = 0.1;
    const badge = badgeGeometry(card, scale, "1/2");
    expect(badge.compact).toBe(true);
    expect(badge.width * scale).toBeCloseTo(12);
    expect(badge.height * scale).toBeCloseTo(12);
    const dotRadius = 3.5 / scale;
    expect(card.right - (badge.left + badge.width)).toBeGreaterThanOrEqual(dotRadius);
  });

  it("starts at the left edge of a card narrower than itself", () => {
    expect(badgeGeometry({ left: 0, right: 20, top: 0 }, 1, "0/1").left).toBe(0);
  });

  it("is hit a little outside its edge, and never from the card itself", () => {
    expect(isInBadge(card, 1, "1/2", { x: 260, y: 36 })).toBe(true);
    expect(isInBadge(card, 1, "1/2", { x: 290, y: 36 })).toBe(true);
    expect(isInBadge(card, 1, "1/2", { x: 293, y: 36 })).toBe(false);
    // 卡片的上边线和卡片里面都不算，不然点卡片会点到它
    expect(isInBadge(card, 1, "1/2", { x: 260, y: 50 })).toBe(false);
    expect(isInBadge(card, 1, "1/2", { x: 200, y: 80 })).toBe(false);
    // 缩小以后它在画布坐标里更大，照样点得中
    const far = badgeGeometry(card, 0.1, "1/2");
    expect(isInBadge(card, 0.1, "1/2", { x: far.left + 60, y: far.top + 60 })).toBe(true);
  });
});

interface FakeCard {
  uuid: string;
  text: string;
  isHiddenBySectionCollapse: boolean;
  collisionBox: { getRectangle: () => Rectangle };
  children?: FakeCard[];
}
const card = (uuid: string, x: number, y: number, more: Partial<FakeCard> = {}): FakeCard => ({
  uuid,
  text: `卡片 ${uuid}`,
  isHiddenBySectionCollapse: false,
  collisionBox: { getRectangle: () => new Rectangle(new Vector(x, y), new Vector(200, 60)) },
  ...more,
});

function fakeBoard(cards: FakeCard[], path = "/research/白板.prg") {
  return {
    uri: { scheme: "file", fsPath: path },
    title: "白板",
    tabName: undefined as string | undefined,
    camera: { currentScale: 1 },
    renderer: { transformWorld2View: (value: unknown) => value, transformView2World: (value: unknown) => value },
    stageStyleManager: {
      currentStyle: {
        Background: { name: "bg", toNewAlpha: (alpha: number) => `bg@${alpha}` },
        StageObjectBorder: { name: "border", toNewAlpha: (alpha: number) => `border@${alpha}` },
      },
    },
    stageManager: {
      get: (id: string) => cards.find((item) => item.uuid === id),
      getEntities: () => cards,
    },
    shapeRenderer: { renderRect: vi.fn(), renderCircle: vi.fn(), renderArc: vi.fn() },
    curveRenderer: { renderSolidLine: vi.fn() },
    textRenderer: { renderText: vi.fn() },
  };
}
const everything = new Rectangle(new Vector(-10000, -10000), new Vector(20000, 20000));

/** 换一份记录，等画布这边读到 */
async function useRecord(lines: string[] | undefined, board: ReturnType<typeof fakeBoard>) {
  mocks.markdown = lines && markdown(lines);
  // 第一次画的时候才开始读、才开始听「记录改了」；之后靠这个通知重读
  renderTaskRings(board as never, everything);
  window.dispatchEvent(new CustomEvent(NODE_RECORD_CHANGED_EVENT, { detail: { root: mocks.root } }));
  // 读是一串接着一串的微任务，让出一轮就都跑完了
  await new Promise((resolve) => setTimeout(resolve, 0));
  for (const renderer of [board.shapeRenderer, board.curveRenderer, board.textRenderer]) {
    Object.values(renderer).forEach((mock) => mock.mockClear());
  }
}

describe("the rings on the canvas", () => {
  beforeEach(() => {
    mocks.mouse = { x: -9999, y: -9999 };
    mocks.openTaskPanel.mockClear();
    setTaskHover(null);
  });

  it("draws a badge with an empty ring, a part ring or a green tick, and nothing on cards without tasks", async () => {
    const board = fakeBoard([card("none", 0, 0), card("part", 0, 100), card("full", 0, 200), card("plain", 0, 300)]);
    await useRecord(
      [
        "## 任务",
        "",
        "- [ ] 一项没做 [甲](../白板.prg#node=none)",
        "- [x] 做了一项 [乙](../白板.prg#node=part)",
        "- [ ] 还有一项 [乙](../白板.prg#node=part)",
        "- [x] 都做完了 [丙](../白板.prg#node=full)",
      ],
      board,
    );
    renderTaskRings(board as never, everything);

    // 三张有任务的卡片上方各一粒徽标，垫的是画布底色；没任务的那张什么都不画
    const pills = board.shapeRenderer.renderRect.mock.calls;
    expect(pills.map(([rect]) => [rect.location.x, rect.location.y, rect.size.x, rect.size.y])).toEqual([
      [141, -24, 47, 20],
      [141, 76, 47, 20],
      [141, 176, 47, 20],
    ]);
    expect(pills[0][1]).toMatchObject({ name: "bg" });
    expect(pills[0][2]).toBe("border@0.25");
    // 圆角取高度的一半
    expect(pills[0][4]).toBe(10);
    // 写着完成几项 / 共几项
    expect(board.textRenderer.renderText.mock.calls.map(([text]) => text)).toEqual(["0/1", "1/2", "1/1"]);

    const arcs = board.shapeRenderer.renderArc.mock.calls;
    // 没做完的两张各一圈底；做了一部分的再画一段
    expect(arcs).toHaveLength(3);
    const progress = arcs.filter(([, , start]) => start === -Math.PI / 2);
    expect(progress).toHaveLength(1);
    // 做了一半：从正上方走半圈
    expect(progress[0][3] - progress[0][2]).toBeCloseTo(Math.PI);
    // 全做完的是一个实心点加对勾（两段线）
    expect(board.shapeRenderer.renderCircle).toHaveBeenCalledTimes(1);
    expect(board.shapeRenderer.renderCircle.mock.calls[0][0]).toMatchObject({ x: 153, y: 186 });
    expect(board.curveRenderer.renderSolidLine).toHaveBeenCalledTimes(2);
  });

  it("leaves the number out when zoomed far out", async () => {
    const board = fakeBoard([card("part", 0, 100)]);
    await useRecord(["## 任务", "", "- [ ] 一项 [乙](../白板.prg#node=part)"], board);
    board.camera.currentScale = 0.2;
    renderTaskRings(board as never, everything);
    expect(board.shapeRenderer.renderRect).toHaveBeenCalledTimes(1);
    expect(board.shapeRenderer.renderArc).toHaveBeenCalledTimes(1);
    expect(board.textRenderer.renderText).not.toHaveBeenCalled();
  });

  it("says how many are left when the mouse is on a ring", async () => {
    const board = fakeBoard([card("part", 0, 100), card("full", 0, 200)]);
    await useRecord(
      [
        "## 任务",
        "",
        "- [x] 做了一项 [乙](../白板.prg#node=part)",
        "- [ ] 还有一项 [乙](../白板.prg#node=part)",
        "- [ ] 还有第二项 [乙](../白板.prg#node=part)",
        "- [x] 都做完了 [丙](../白板.prg#node=full)",
      ],
      board,
    );
    const written = () => board.textRenderer.renderText.mock.calls.map(([text]) => text);
    renderTaskRings(board as never, everything);
    // 鼠标不在上面：只有两粒徽标上的数
    expect(written()).toEqual(["1/3", "1/1"]);

    board.textRenderer.renderText.mockClear();
    mocks.mouse = { x: 160, y: 86 };
    renderTaskRings(board as never, everything);
    expect(written()).toEqual(["1/3", "1/1", "nodeRecord.tasks.ringOpen:2/3"]);
    // 提示在徽标上方，不盖住它
    const hint = board.shapeRenderer.renderRect.mock.calls.at(-1)![0];
    expect(hint.location.y + hint.size.y).toBeLessThan(76);

    board.textRenderer.renderText.mockClear();
    mocks.mouse = { x: 160, y: 186 };
    renderTaskRings(board as never, everything);
    expect(written()).toEqual(["1/3", "1/1", "nodeRecord.tasks.ringDone:0/1"]);
  });

  it("finds the ring under a point, and opens the list filtered to that card when it is clicked", async () => {
    const board = fakeBoard([card("part", 0, 100), card("hidden", 0, 300, { isHiddenBySectionCollapse: true })]);
    await useRecord(
      ["## 任务", "", "- [ ] 一项 [乙](../白板.prg#node=part)", "- [ ] 收起来的 [丁](../白板.prg#node=hidden)"],
      board,
    );
    expect(findTaskRing(board as never, new Vector(100, 130))).toBeNull();
    // 收进分组框里看不见的卡片，徽标不画也点不中
    expect(findTaskRing(board as never, new Vector(160, 286))).toBeNull();
    const ring = findTaskRing(board as never, new Vector(160, 86));
    expect(ring).toMatchObject({ id: "part", label: "卡片 part", count: { total: 1, done: 0 } });

    showTasksOfRing(board as never, ring!);
    await vi.waitFor(() => expect(mocks.openTaskPanel).toHaveBeenCalled());
    expect(mocks.openTaskPanel).toHaveBeenCalledWith({
      only: { board: "/research/白板.prg", card: "part", label: "卡片 part" },
    });
  });

  it("draws nothing on a past-stage board, on a board outside the project, or outside the view", async () => {
    const board = fakeBoard([card("part", 0, 100)]);
    await useRecord(["## 任务", "", "- [ ] 一项 [乙](../白板.prg#node=part)"], board);

    const past = fakeBoard([card("part", 0, 100)]);
    past.tabName = "历史阶段 · 11-21 组会";
    renderTaskRings(past as never, everything);
    expect(past.shapeRenderer.renderArc).not.toHaveBeenCalled();

    const outside = fakeBoard([card("part", 0, 100)], "/elsewhere/白板.prg");
    renderTaskRings(outside as never, everything);
    expect(outside.shapeRenderer.renderArc).not.toHaveBeenCalled();

    renderTaskRings(board as never, new Rectangle(new Vector(5000, 5000), new Vector(100, 100)));
    expect(board.shapeRenderer.renderArc).not.toHaveBeenCalled();
    renderTaskRings(board as never, everything);
    expect(board.shapeRenderer.renderArc).toHaveBeenCalled();
  });

  it("follows the record: the ring goes once the task is sealed away", async () => {
    const board = fakeBoard([card("part", 0, 100)]);
    await useRecord(["## 任务", "", "- [x] 做完了 [乙](../白板.prg#node=part)"], board);
    expect(findTaskRing(board as never, new Vector(160, 86))).not.toBeNull();
    // 阶段总结以后，做完的封存走了，「进行中」里不再有它
    await useRecord(["## 任务", ""], board);
    expect(findTaskRing(board as never, new Vector(160, 86))).toBeNull();
    renderTaskRings(board as never, everything);
    expect(board.shapeRenderer.renderRect).not.toHaveBeenCalled();
    expect(board.shapeRenderer.renderCircle).not.toHaveBeenCalled();
  });

  it("dims the cards an item is not linked to while the mouse is on it, keeping a linked section's cards lit", async () => {
    const inside = card("inside", 20, 420);
    const section = card("section", 0, 400, { children: [inside] });
    const board = fakeBoard([card("linked", 0, 0), card("other", 0, 100), section, inside]);
    await useRecord(["## 任务", ""], board);

    setTaskHover([{ board: "/research/白板.prg", card: "linked" }]);
    renderTaskRings(board as never, everything);
    const veiled = () => board.shapeRenderer.renderRect.mock.calls.map(([rect]) => rect.location.y + 2);
    // 关联的那张保持原样；别的卡片压暗；分组框本身不压（压了会连框里的一起盖住）
    expect(veiled()).toEqual([100, 420]);
    expect(board.shapeRenderer.renderRect.mock.calls[0][1]).toBe("bg@0.62");

    board.shapeRenderer.renderRect.mockClear();
    setTaskHover([{ board: "/research/白板.prg", card: "section" }]);
    renderTaskRings(board as never, everything);
    // 关联的是分组框：框里的卡片也保持原样
    expect(veiled()).toEqual([0, 100]);

    board.shapeRenderer.renderRect.mockClear();
    // 关联的是别的白板、或者卡片已经删了：这块白板不变
    setTaskHover([{ board: "/research/另一块.prg", card: "linked" }]);
    renderTaskRings(board as never, everything);
    setTaskHover([{ board: "/research/白板.prg", card: "gone" }]);
    renderTaskRings(board as never, everything);
    setTaskHover(null);
    renderTaskRings(board as never, everything);
    expect(board.shapeRenderer.renderRect).not.toHaveBeenCalled();
  });
});
