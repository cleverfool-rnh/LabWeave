// @vitest-environment jsdom
import { Vector } from "@graphif/data-structures";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resolveBoard: vi.fn(),
  openBoards: vi.fn(),
  resolveDropTarget: vi.fn(),
  markPlaced: vi.fn(),
  clearPlaced: vi.fn(async () => undefined),
  readImage: vi.fn(),
  nudge: vi.fn(),
  track: vi.fn(),
  focus: vi.fn(),
  focusCard: vi.fn(),
  openFile: vi.fn(),
  warning: vi.fn(),
  success: vi.fn(),
}));

type Box = { shapes: { location: Vector; size: Vector }[]; getRectangle(): { location: Vector; size: Vector } };

vi.mock("@/core/service/Settings", () => ({ Settings: {} }));
vi.mock("@/core/Project", () => ({ Project: class FakeProject {} }));
vi.mock("@/core/stage/stageObject/collisionBox/collisionBox", () => ({
  CollisionBox: class {
    constructor(public shapes: { location: Vector; size: Vector }[]) {}
    getRectangle() {
      return this.shapes[0];
    }
  },
}));
vi.mock("@/core/stage/stageObject/entity/TextNode", () => ({
  TextNode: class {
    kind = "text";
    uuid = "node-1";
    geometryCenter = new Vector(7, 7);
    collisionBox: Box;
    constructor(
      public project: unknown,
      public options: { text: string; details: unknown; sizeAdjust: string; collisionBox: Box },
    ) {
      this.collisionBox = options.collisionBox;
    }
  },
}));
vi.mock("@/core/stage/stageObject/entity/ImageNode", () => ({
  ImageNode: class {
    kind = "image";
    constructor(
      public project: unknown,
      public options: { attachmentId: string; scale: number; collisionBox: Box },
    ) {}
  },
}));
vi.mock("@/core/stage/stageObject/entity/UrlNode", () => ({
  UrlNode: class {
    static width = 300;
    static height = 150;
    kind = "url";
    constructor(
      public project: unknown,
      public options: { title: string; url: string; collisionBox: Box },
    ) {}
  },
}));
vi.mock("@/core/stage/stageObject/tools/entityDetailsManager", () => ({
  DetailsManager: { markdownToDetails: (markdown: string) => [{ markdown }] },
}));
vi.mock("@/core/service/GlobalMenu", () => ({ onOpenFile: mocks.openFile }));
vi.mock("@/core/TabWorkspace", () => ({ TabWorkspace: { focus: mocks.focus } }));
vi.mock("sonner", () => ({ toast: { warning: mocks.warning, success: mocks.success } }));
vi.mock("i18next", () => ({
  default: {
    t: (key: string, options?: Record<string, unknown>) =>
      options?.n === undefined
        ? key.replace(/^inspiration\./, "")
        : `${key.replace(/^inspiration\./, "")} ${options.n}`,
  },
}));
vi.mock("./ActivityLog", () => ({ trackActivityBoards: mocks.track }));
vi.mock("./BoardPicker", () => ({
  resolveBoard: mocks.resolveBoard,
  openBoards: mocks.openBoards,
  boardName: (board: { name: string }) => board.name,
}));
vi.mock("./DocumentTab", () => ({ documentText: (key: string) => key }));
vi.mock("./Inspiration", () => ({
  markInspirationPlaced: mocks.markPlaced,
  clearInspirationPlaced: mocks.clearPlaced,
}));
vi.mock("./NodeRecordMedia", () => ({ readProjectImage: mocks.readImage }));
vi.mock("./OverlapResolver", () => ({ nudgeEntitiesOutOfOverlap: mocks.nudge }));
vi.mock("./ReportLinks", () => ({ focusCard: mocks.focusCard }));
vi.mock("./ResearchDrop", () => ({ resolveDropTarget: mocks.resolveDropTarget }));
vi.mock("./ResearchFolder", () => ({
  ResearchFolder: {
    isInside: (path: string) => path.startsWith("/research/"),
    toRelative: (path: string) => path.slice("/research/".length),
    toAbsolute: (path: string) => `/research/${path}`,
  },
}));

import { Project } from "@/core/Project";
import { activeTabAtom, store, tabsAtom } from "@/state";
import type { Inspiration } from "./Inspiration";
import {
  dropInspirationAtClientPoint,
  inspirationBoardNotes,
  revealPlacedInspiration,
  sendInspirationToBoard,
} from "./InspirationToBoard";

const root = "/research";
const item: Inspiration = {
  id: "card-1",
  kind: "idea",
  text: "换个损失函数",
  tags: [],
  images: [],
  links: [],
  forAi: false,
  author: "user",
  createdAt: "2026-12-05T00:00:00.000Z",
  updatedAt: "2026-12-05T00:00:00.000Z",
  done: false,
  placed: [],
};
const choice = { key: "board-main", name: "主线", folder: "", open: true };

type Added = { kind: string; options: Record<string, unknown> & { collisionBox: Box } };

function fakeBoard(overrides: Record<string, unknown> = {}) {
  const added: Added[] = [];
  const sections: unknown[] = [];
  let attachments = 0;
  const board = Object.assign(new (Project as unknown as new () => object)(), {
    id: "board-main",
    name: "主线",
    closing: false,
    isDraft: false,
    uri: { scheme: "file", fsPath: "/research/实验/主线.prg" },
    camera: { location: new Vector(500, 400) },
    stageManager: {
      add: vi.fn((node) => added.push(node)),
      goInSection: vi.fn(),
      getEntities: vi.fn(() => [{ uuid: "node-1" }]),
    },
    sectionMethods: { getSectionsByInnerLocation: vi.fn(() => sections) },
    historyManager: { recordStep: vi.fn() },
    addAttachment: vi.fn(() => `attachment-${++attachments}`),
    ...overrides,
  });
  return { board, added, sections };
}

describe("sending an inspiration card to a board", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.set(tabsAtom, []);
    store.set(activeTabAtom, undefined);
    mocks.markPlaced.mockResolvedValue(item);
  });

  it("puts a text node in the middle of the chosen board's view, saves the board and marks the card", async () => {
    const { board, added } = fakeBoard();
    store.set(tabsAtom, [board as never]);
    mocks.resolveBoard.mockResolvedValue(board);

    expect(await sendInspirationToBoard(root, item, choice)).toBe(true);

    expect(mocks.track).toHaveBeenCalledWith([board]);
    expect(added).toHaveLength(1);
    expect(added[0].options.text).toBe("换个损失函数");
    expect(added[0].options.sizeAdjust).toBe("manual");
    expect(added[0].options.details).toEqual([]);
    // 300x150 的节点以 (500, 400) 为中心，左上角在 (350, 325)
    expect(added[0].options.collisionBox.shapes[0].location).toEqual(new Vector(350, 325));
    expect(mocks.nudge).toHaveBeenCalledWith(board, [added[0]]);
    expect(board.historyManager.recordStep).toHaveBeenCalledOnce();
    expect(mocks.markPlaced).toHaveBeenCalledWith(root, "card-1", {
      board: "主线",
      path: "实验/主线.prg",
      nodeId: "node-1",
    });
    // 不把用户从眼前的页面带走，只给一个「去看看」
    expect(mocks.focus).not.toHaveBeenCalled();
    expect(mocks.success).toHaveBeenCalledOnce();
    mocks.success.mock.calls[0][1].action.onClick();
    expect(mocks.focus).toHaveBeenCalledWith("board-main");
  });

  it("lays images out under the text, three to a row, and links to the right", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveBoard.mockResolvedValue(board);
    mocks.readImage.mockImplementation(async (_root: string, path: string) => ({
      bytes: new Uint8Array([1]),
      type: "image/png",
      width: path === "wide.png" ? 600 : 100,
      height: 100,
    }));
    const rich: Inspiration = {
      ...item,
      images: ["wide.png", "a.png", "b.png", "c.png"].map((path) => ({ path, width: 1, height: 1, alt: "" })),
      source: { kind: "video", ref: "https://www.bilibili.com/video/BV1xx411c7mD", title: "讲 RoPE 的视频", time: 754 },
      links: [{ url: "https://www.zhihu.com/question/1", title: "知乎讨论" }],
    };

    await sendInspirationToBoard(root, rich, choice);

    expect(mocks.readImage.mock.calls.map((call) => call[1])).toEqual(["wide.png", "a.png", "b.png", "c.png"]);
    const images = added.filter((node) => node.kind === "image");
    expect(images.map((node) => node.options.attachmentId)).toEqual([
      "attachment-1",
      "attachment-2",
      "attachment-3",
      "attachment-4",
    ]);
    // 最长边缩到 300，小图不放大
    expect(images[0].options.scale).toBe(0.5);
    expect(images[1].options.scale).toBe(1);
    // 文字节点左上角 (350, 325)，高 150；图片从 325 + 150 + 24 开始，三张一行，下一行让过这一行最高的那张
    expect(images.map((node) => node.options.collisionBox.shapes[0].location)).toEqual([
      new Vector(350, 499),
      new Vector(350 + 300 + 24, 499),
      new Vector(350 + 300 + 24 + 100 + 24, 499),
      new Vector(350, 499 + 100 + 24),
    ]);

    const links = added.filter((node) => node.kind === "url");
    expect(links.map((node) => [node.options.title, node.options.url])).toEqual([
      ["讲 RoPE 的视频", "https://www.bilibili.com/video/BV1xx411c7mD?t=754"],
      ["知乎讨论", "https://www.zhihu.com/question/1"],
    ]);
    expect(links.map((node) => node.options.collisionBox.shapes[0].location)).toEqual([
      new Vector(350 + 300 + 24, 325),
      new Vector(350 + 300 + 24, 325 + 150 + 24),
    ]);
    expect(mocks.nudge).toHaveBeenCalledWith(board, added);
  });

  it("only makes link nodes for http(s) addresses, and lays huge images out at the image node's smallest scale", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveBoard.mockResolvedValue(board);
    mocks.readImage.mockResolvedValue({ bytes: new Uint8Array([1]), type: "image/png", width: 6000, height: 1000 });
    const risky: Inspiration = {
      ...item,
      images: [{ path: "huge.png", width: 1, height: 1, alt: "" }],
      source: { kind: "web", ref: "file:///System/Applications/Calculator.app", title: "arXiv 论文" },
      links: [
        { url: "javascript:alert(1)", title: "脚本" },
        { url: "https://arxiv.org/abs/2104.09864", title: "RoPE" },
      ],
    };

    await sendInspirationToBoard(root, risky, choice);

    const links = added.filter((node) => node.kind === "url");
    expect(links.map((node) => node.options.url)).toEqual(["https://arxiv.org/abs/2104.09864"]);
    // 300 / 6000 = 0.05，图片节点最小 0.1，排版也按 0.1 算：600 × 100
    const [image] = added.filter((node) => node.kind === "image");
    expect(image.options.scale).toBe(0.1);
    expect(image.options.collisionBox.shapes[0].size).toEqual(new Vector(600, 100));
  });

  it("does not put anything on the board when an image can't be read", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveBoard.mockResolvedValue(board);
    mocks.readImage.mockRejectedValue(new Error("gone"));

    await expect(
      sendInspirationToBoard(root, { ...item, images: [{ path: "a.png", width: 1, height: 1, alt: "" }] }, choice),
    ).rejects.toThrow("gone");

    expect(added).toEqual([]);
    expect(mocks.markPlaced).not.toHaveBeenCalled();
  });

  it("puts the node and everything it brought into the section it lands in", async () => {
    const { board, added, sections } = fakeBoard();
    sections.push({ name: "框" });
    mocks.resolveBoard.mockResolvedValue(board);

    await sendInspirationToBoard(root, { ...item, links: [{ url: "https://example.com/a", title: "" }] }, choice);

    expect(added).toHaveLength(2);
    expect(board.stageManager.goInSection).toHaveBeenCalledWith(added, sections[0]);
  });

  it("names a card with no text after its source or first link", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveBoard.mockResolvedValue(board);

    await sendInspirationToBoard(
      root,
      { ...item, text: "", links: [{ url: "https://example.com/a", title: "" }] },
      choice,
    );

    expect(added[0].options.text).toBe("https://example.com/a");
  });

  it("records an unsaved draft board without a path", async () => {
    const { board } = fakeBoard({ isDraft: true, uri: { scheme: "draft", fsPath: "" } });
    mocks.resolveBoard.mockResolvedValue(board);

    await sendInspirationToBoard(root, item, choice);

    expect(mocks.markPlaced).toHaveBeenCalledWith(root, "card-1", { board: "主线", path: "", nodeId: "node-1" });
  });

  it("does nothing but warn when the board can't be opened or is closing", async () => {
    mocks.resolveBoard.mockResolvedValue(undefined);
    expect(await sendInspirationToBoard(root, item, choice)).toBe(false);

    const { board, added } = fakeBoard({ closing: true });
    mocks.resolveBoard.mockResolvedValue(board);
    expect(await sendInspirationToBoard(root, item, choice)).toBe(false);

    expect(mocks.warning).toHaveBeenCalledTimes(2);
    expect(added).toEqual([]);
    expect(mocks.markPlaced).not.toHaveBeenCalled();
  });
});

describe("the notes a board node carries", () => {
  it("lists the source with its link, the quote, tags and links, so the board's AI text has them", () => {
    const notes = inspirationBoardNotes({
      ...item,
      tags: ["位置编码", "RoPE"],
      source: {
        kind: "video",
        ref: "https://www.bilibili.com/video/BV1xx411c7mD",
        title: "讲 [RoPE] 的视频",
        time: 754,
        quote: "第一行\n第二行",
      },
      links: [{ url: "https://example.com/a", title: "" }],
    });

    expect(notes).toBe(
      [
        "board.source[讲 \\[RoPE\\] 的视频 · sites.bilibili · 12:34](https://www.bilibili.com/video/BV1xx411c7mD?t=754)",
        "",
        "> 第一行",
        "> 第二行",
        "",
        "board.tags#位置编码 #RoPE",
        "",
        "board.links",
        "- [https://example.com/a](https://example.com/a)",
      ].join("\n"),
    );
  });

  it("is empty for a card that is only text", () => {
    expect(inspirationBoardNotes(item)).toBe("");
  });

  it("gives the node its notes", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveBoard.mockResolvedValue(board);
    mocks.markPlaced.mockResolvedValue(item);

    await sendInspirationToBoard(root, { ...item, tags: ["想法"] }, choice);

    expect(added[0].options.details).toEqual([{ markdown: "board.tags#想法" }]);
  });
});

describe("dragging an inspiration card onto a board", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    store.set(tabsAtom, []);
    store.set(activeTabAtom, undefined);
    mocks.markPlaced.mockResolvedValue(item);
  });

  it("creates the node where the card was dropped and switches to that board", async () => {
    const { board, added } = fakeBoard();
    mocks.resolveDropTarget.mockReturnValue({ project: board, worldPos: new Vector(120, -40) });

    expect(await dropInspirationAtClientPoint(root, item, 800, 300)).toBe(true);

    expect(mocks.resolveDropTarget).toHaveBeenCalledWith(800, 300);
    expect(mocks.focus).toHaveBeenCalledWith("board-main");
    expect(added[0].options.collisionBox.shapes[0].location).toEqual(new Vector(120, -40));
    // 落在哪就放在哪，不自动挪开
    expect(mocks.nudge).not.toHaveBeenCalled();
    expect(board.historyManager.recordStep).toHaveBeenCalledOnce();
    expect(mocks.markPlaced).toHaveBeenCalledOnce();
  });

  it("warns and leaves the card alone when no board is open", async () => {
    mocks.resolveDropTarget.mockReturnValue(null);

    expect(await dropInspirationAtClientPoint(root, item, 800, 300)).toBe(false);

    expect(mocks.warning).toHaveBeenCalledWith("drop.noBoard");
    expect(mocks.markPlaced).not.toHaveBeenCalled();
  });
});

describe("going back to the node a card became", () => {
  const at = "2026-12-05T11:00:00.000Z";
  const saved = { board: "主线", path: "实验/主线.prg", nodeId: "node-1", at };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("opens the saved board and points the camera at the node", async () => {
    const { board } = fakeBoard();
    mocks.openFile.mockResolvedValue(board);

    await revealPlacedInspiration(root, item, saved);

    expect(mocks.openFile.mock.calls[0][0].path).toBe("/research/实验/主线.prg");
    expect(mocks.focusCard).toHaveBeenCalledWith(board, "node-1");
    expect(mocks.warning).not.toHaveBeenCalled();
  });

  it("finds a draft board among the open ones", async () => {
    const other = fakeBoard({ id: "other" }).board;
    other.stageManager.getEntities.mockReturnValue([]);
    const { board } = fakeBoard();
    mocks.openBoards.mockReturnValue([other, board]);

    await revealPlacedInspiration(root, item, { ...saved, path: "" });

    expect(mocks.openFile).not.toHaveBeenCalled();
    expect(mocks.focus).toHaveBeenCalledWith("board-main");
    expect(mocks.focusCard).toHaveBeenCalledWith(board, "node-1");
  });

  it("offers to take the mark off when the node or the board is gone", async () => {
    const { board } = fakeBoard();
    board.stageManager.getEntities.mockReturnValue([]);
    mocks.openFile.mockResolvedValue(board);

    await revealPlacedInspiration(root, item, saved);
    expect(mocks.warning.mock.calls[0][0]).toBe("nodeGone");

    mocks.openBoards.mockReturnValue([]);
    await revealPlacedInspiration(root, item, { ...saved, board: "草稿", path: "" });
    expect(mocks.warning.mock.calls[1][0]).toBe("boardGone");

    mocks.warning.mock.calls[1][1].action.onClick();
    expect(mocks.clearPlaced).toHaveBeenCalledWith(root, "card-1");
    expect(mocks.focusCard).not.toHaveBeenCalled();
  });
});
