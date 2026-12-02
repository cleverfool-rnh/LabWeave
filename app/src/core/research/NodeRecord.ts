import { fingerprint, under } from "./ProjectRecord";

/*
 * 两次阶段总结之间手填的记录：用户自己记的任务和备注。和自动记的活动记录是两份，写汇报时都用。
 *
 *   项目文件夹/进展记录/进行中.md           上次总结以后记的
 *   项目文件夹/进展记录/2026-11-21 组会.md   总结时封存的那一段
 *
 * 都是普通的 Markdown，分两节（任务、备注），每条是一行列表项，任务带勾选框，
 * 后面缩进的几行是详细内容、关联的链接和图片；文字里的 #实验 是标签。Obsidian 里能直接看和改；
 * 程序改的时候只动那一条占的几行，别的字、别的节、开头的属性都原样留着。
 *
 * 2026-12 以前是四节（进展、待办、问题与决定、下一步）。旧文件照样能读（怎么对应见 sourceSections）；
 * 封存的旧文件不改，「进行中」那一份在新版第一次往里写时并成两节（upgradeRecordMarkdown）。
 *
 * 解析和改写 Markdown 的部分出自同伴 cleverfool-rnh 的 PR（xw-Soleil/LabWeave 第 1 号）里的 WeeklyProgress.ts。
 * 这里把「按周一份」换成了「按阶段一份」，读写不再经过 Rust，另加了总结时封存、把没做完的带到下一段。
 */

export type RecordKind = "task" | "note";
export const RECORD_KINDS: readonly RecordKind[] = ["task", "note"];
/** 清单里分的三组：没完成的任务、完成了的任务、备注 */
export type RecordGroup = "open" | "finished" | "note";
export const RECORD_GROUPS: readonly RecordGroup[] = ["open", "finished", "note"];
export interface RecordLink {
  label: string;
  href: string;
}
export interface RecordItem {
  id: string;
  kind: RecordKind;
  text: string;
  summary?: string;
  /** 备注没有完成不完成，总是 false */
  done: boolean;
  /** 文字里写的标签，不带 #，照出现的先后，不重复 */
  tags: string[];
  links: RecordLink[];
  images?: RecordLink[];
}
export interface RecordItemOptions {
  summary?: string;
  images?: RecordLink[];
  links?: RecordLink[];
  /** 任务：记下来就是已完成的 */
  done?: boolean;
}
export interface RecordItemUpdate {
  summary: string;
  text: string;
  links: RecordLink[];
  images: RecordLink[];
}
export interface NodeRecord {
  /** 哪一份：「进行中」，或者封存它的那个节点的名字（2026-11-21 组会） */
  name: string;
  /** 文件在哪，相对项目文件夹 */
  path: string;
  markdown: string;
  /** 读进来时内容的指纹；文件还没有时是空的。存的时候拿它对一下，这期间别处改过就不覆盖 */
  revision: string;
  items: RecordItem[];
  links: RecordLink[];
}

type StoredRecord = Omit<NodeRecord, "items" | "links">;
export const NODE_RECORD_CHANGED_EVENT = "research:node-record-changed";
export const RECORD_DIRECTORY = "进展记录";
/** 上个节点以后记的那一份 */
export const CURRENT_RECORD = "进行中";

const pendingRecordWrites = new Set<Promise<unknown>>();

export function trackRecordWrite<T>(task: Promise<T>): Promise<T> {
  const settled = task.then(
    () => undefined,
    () => undefined,
  );
  pendingRecordWrites.add(settled);
  void settled.then(() => pendingRecordWrites.delete(settled));
  return task;
}

/** 等「任务」页签、记录面板和封存正在写的文件全部落盘 */
export async function flushNodeRecordWrites(): Promise<void> {
  while (pendingRecordWrites.size > 0) {
    await Promise.allSettled([...pendingRecordWrites]);
  }
}
const titles: Record<RecordKind, string> = { task: "任务", note: "备注" };
/**
 * 文件里认得的小节。前两个是现在的；后四个是旧版的四节，照样能读：
 *   进展       已完成的任务（自己带了没勾的勾选框的，照勾选框）
 *   待办       任务，勾没勾照旧
 *   问题与决定  带勾选框的是任务，不带的是备注
 *   下一步     任务，勾没勾照旧
 */
const sourceSections = {
  任务: "task",
  备注: "note",
  进展: "legacyDone",
  待办: "legacyTodo",
  问题与决定: "legacyNotes",
  下一步: "legacyNext",
} as const;
type SourceSection = (typeof sourceSections)[keyof typeof sourceSections];
const isLegacy = (section: SourceSection | undefined) => !!section && section !== "task" && section !== "note";
/** 封存时零散的字（不属于哪一条事项的）归到这一节，免得丢 */
const LOOSE_TITLE = "其他";
const recordHeading = (name: string) => `# ${RECORD_DIRECTORY} · ${name}`;

/** 记录的文件名：节点的名字，去掉文件名里不能有的符号 */
export function recordFileName(name: string): string {
  const safe = name
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/, "")
    .trim();
  return safe || CURRENT_RECORD;
}

/** 相对项目文件夹的路径 */
export const recordPath = (name: string) => `${RECORD_DIRECTORY}/${recordFileName(name)}.md`;

export function recordTemplate(name: string): string {
  return `${recordHeading(name)}\n\n${RECORD_KINDS.map((kind) => `## ${titles[kind]}\n`).join("\n")}`;
}

const stored = (name: string, markdown: string, revision = fingerprint(markdown)): StoredRecord => ({
  name,
  path: recordPath(name),
  markdown,
  revision,
});

/** 读写记录文件用的接口，路径都是完整路径。默认是桌面端的文件接口，测试里换成假的 */
export interface RecordFiles {
  /** 文件不存在给 undefined */
  read(path: string): Promise<string | undefined>;
  /** 文件夹不存在会先建 */
  write(path: string, text: string): Promise<void>;
  /** 文件夹里的文件名；文件夹不存在给空 */
  names(folder: string): Promise<string[]>;
  /** 包在写的外面：桌面端用它照顾正开着这篇笔记的标签页。没有就直接写 */
  guard?(path: string, write: () => Promise<void>): Promise<void>;
}

const desktopFiles: RecordFiles = {
  async read(path) {
    const fs = await import("@tauri-apps/plugin-fs");
    return (await fs.exists(path)) ? fs.readTextFile(path) : undefined;
  },
  async write(path, text) {
    const fs = await import("@tauri-apps/plugin-fs");
    const folder = path.replace(/\\/g, "/").slice(0, path.replace(/\\/g, "/").lastIndexOf("/"));
    if (!(await fs.exists(folder))) await fs.mkdir(folder, { recursive: true });
    await fs.writeTextFile(path, text);
  },
  async names(folder) {
    const fs = await import("@tauri-apps/plugin-fs");
    return (await fs.exists(folder))
      ? (await fs.readDir(folder)).filter((entry) => entry.isFile).map((entry) => entry.name)
      : [];
  },
  async guard(path, write) {
    const [{ DocumentTab }, { documentKey }, { store, tabsAtom }, { notifyResearchFilesChanged }] = await Promise.all([
      import("./DocumentTab"),
      import("./DocumentFile"),
      import("@/state"),
      import("./ResearchFolder"),
    ]);
    const key = documentKey(path);
    const opened = store
      .get(tabsAtom)
      .filter(
        (tab): tab is InstanceType<typeof DocumentTab> => tab instanceof DocumentTab && documentKey(tab.path) === key,
      );
    if (opened.some((tab) => tab.hasUnsavedChanges || tab.saving || tab.loadingMarkdown || tab.closing)) {
      throw new Error("nodeRecord.documentBusy");
    }
    // Reserve clean editors during the write so a simultaneous Ctrl+S cannot race it.
    opened.forEach((tab) => {
      tab.loadingMarkdown = true;
      tab.changed();
    });
    try {
      await write();
    } finally {
      opened.forEach((tab) => {
        tab.loadingMarkdown = false;
        tab.changed();
      });
    }
    // loadMarkdown also checks for edits made while its asynchronous read is in flight.
    await Promise.all(opened.filter((tab) => !tab.hasUnsavedChanges).map((tab) => tab.loadMarkdown(true)));
    notifyResearchFilesChanged();
  },
};

function inlineCodeRanges(text: string): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (let start = 0; start < text.length; start++) {
    if (text[start] !== "`") continue;
    let slashes = 0;
    for (let index = start - 1; index >= 0 && text[index] === "\\"; index--) slashes++;
    if (slashes % 2) continue;
    let openingEnd = start + 1;
    while (text[openingEnd] === "`") openingEnd++;
    let next = text.indexOf("`", openingEnd);
    let closingEnd = -1;
    while (next >= 0) {
      let end = next + 1;
      while (text[end] === "`") end++;
      if (end - next === openingEnd - start) {
        closingEnd = end;
        break;
      }
      next = text.indexOf("`", end);
    }
    if (closingEnd >= 0) {
      ranges.push({ start, end: closingEnd });
      start = closingEnd - 1;
    } else start = openingEnd - 1;
  }
  return ranges;
}

function maskInlineCode(text: string): string {
  let masked = text;
  for (const range of inlineCodeRanges(text).reverse())
    masked = masked.slice(0, range.start) + " ".repeat(range.end - range.start) + masked.slice(range.end);
  return masked;
}

function inlineLinks(text: string): RecordLink[] {
  const links: RecordLink[] = [];
  const source = maskInlineCode(text);
  for (const match of source.matchAll(/(?<!!)\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)/g)) {
    links.push({ label: match[1], href: match[2] ?? match[3] });
  }
  for (const match of source.matchAll(/(?<!!)\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g)) {
    links.push({ label: match[2] ?? match[1], href: match[1] });
  }
  return links;
}

function inlineImages(text: string): RecordLink[] {
  const links: RecordLink[] = [];
  const source = maskInlineCode(text);
  for (const match of source.matchAll(/!\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)/g)) {
    links.push({ label: match[1], href: match[2] ?? match[3] });
  }
  for (const match of source.matchAll(/!\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g)) {
    links.push({ label: match[2] ?? match[1].split("/").at(-1) ?? "", href: match[1] });
  }
  return links;
}

function visibleText(text: string, trim = true): string {
  const render = (value: string) =>
    value
      .replace(/!\[[^\]\n]*\]\(\s*(?:<[^>\n]+>|[^\s)]+)(?:\s+"[^"\n]*")?\s*\)/g, "")
      .replace(/!\[\[[^\]\n]+\]\]/g, "")
      .replace(/\[([^\]\n]*)\]\(\s*(?:<[^>\n]+>|[^\s)]+)(?:\s+"[^"\n]*")?\s*\)/g, "$1")
      .replace(/\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g, (_, target: string, label?: string) => label ?? target);
  let visible = "";
  let from = 0;
  for (const code of inlineCodeRanges(text)) {
    visible += render(text.slice(from, code.start)) + text.slice(code.start, code.end);
    from = code.end;
  }
  visible += render(text.slice(from));
  return trim ? visible.trim() : visible;
}

const titledDetail = /^\*\*((?:\\.|[^*])+)\*\*[ \t]+(?:—|–|--)[ \t]?(.*)$/;
const itemLine = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[([ xX])\][ \t]+)?)(.*)$/;
function plainTitle(title: string): string {
  return title.replace(/\\([\\*])/g, "$1");
}
function titleMarkdown(title: string): string {
  return title
    .replace(/[\r\n]+/g, " ")
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/\*/g, "\\*");
}

function shortPhrase(value: string, limit: number): string {
  const characters = [...value];
  if (characters.length <= limit) return value;
  if (limit < 3) return characters.slice(0, Math.max(0, limit)).join("");
  const uncertainty =
    /尚未|仍未|还没|未能|无法|不能|不支持|没有|是否|能否|何时|如何|为什么|\b(?:not|never|cannot|can't|whether|why|how)\b/i.exec(
      value,
    );
  if (uncertainty && uncertainty.index > limit / 2) {
    const suffix = value.slice(uncertainty.index);
    const suffixBudget = Math.min([...suffix].length, Math.floor(limit * 0.6));
    return `${shortPhrase(value.slice(0, uncertainty.index), limit - suffixBudget - 1)} ${shortPhrase(suffix, suffixBudget)}`;
  }
  const prefix = characters.slice(0, Math.max(1, limit - 1)).join("");
  const boundary = prefix.lastIndexOf(" ");
  return `${boundary >= limit / 2 ? prefix.slice(0, boundary) : prefix}${/[?？]$/.test(value) ? value.at(-1) : "…"}`;
}

function alternativeKeywords(value: string, limit: number): string {
  if ([...value].length <= limit || /不|未|没有|\b(?:not|without|never)\b/i.test(value))
    return shortPhrase(value, limit);
  const subject =
    value
      .split(/(?:的|用于|用来|针对|面向|进行|开展)|\s+(?:for|using|with)\s+/i)
      .filter(Boolean)
      .at(-1) ?? value;
  if ([...subject].length > limit && /(?:设计|开发|实现|验证|研究|分析|调研|方案|路线|方向)$/.test(subject)) {
    return `…${[...subject].slice(-(limit - 1)).join("")}`;
  }
  return shortPhrase(subject, limit);
}

/**
 * 文字里的标签：#实验、#数据/清洗。前面要是行首或空白；里面是字、数字、下划线、连字符、斜杠，
 * 至少有一个不是数字（和 Obsidian 的规矩一样，「#3」不算）。
 */
const tagPattern = /(?<![^\s])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

/** 一行里的标签。行内代码里的、链接和图片里的（名字和地址，比如 #node=…）都不算 */
function tagsIn(line: string): string[] {
  let source = maskInlineCode(line);
  for (const token of referenceTokens(line))
    source = source.slice(0, token.start) + " ".repeat(token.end - token.start) + source.slice(token.end);
  return [...source.matchAll(tagPattern)].map((match) => match[1]);
}

/** 把一句话按标签切开，界面上好把标签显示得浅一些。只切这一条认出来的标签（tags），别的 # 原样留着 */
export function splitByTags(text: string, tags: readonly string[]): { text: string; tag: boolean }[] {
  const parts: { text: string; tag: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(tagPattern)) {
    if (!tags.includes(match[1])) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index), tag: false });
    parts.push({ text: match[0], tag: true });
    last = match.index + match[0].length;
  }
  if (last < text.length || parts.length === 0) parts.push({ text: text.slice(last), tag: false });
  return parts;
}

/** A deterministic title suggestion, retaining uncertainty; the original detail is never rewritten. */
export function summarizeRecordItem(text: string): string {
  const details = markdownLines(text).lines;
  const prose = contentLines(details);
  const original = visibleText(details.filter((_, index) => prose[index]).join("\n"));
  let source = original
    .replace(/(?:\*\*|__|~~|`)/g, "")
    .replace(/^[ \t]*(?:[-*+]\s+)?(?:\[[ xX]\]\s+)?/gm, "")
    .replace(/[ \t]+/g, " ")
    .trim();
  // 标签不进标题；整条只有标签的才留着
  const untagged = source
    .replace(tagPattern, "")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (untagged) source = untagged;
  if (!source) return "";
  const leadingFiller =
    /^(?:(?:本周|这周|目前|当前|现在|下周|未来|接下来|后续)(?:的)?|(?:我们|我)(?:这边)?|主要(?:是)?|具体来说[，,:：]?|关于|针对|打算|希望|需要|想要|先要)[，,：:\s]*/;
  while (leadingFiller.test(source)) source = source.replace(leadingFiller, "");
  const englishFiller =
    /^(?:this week|next week|currently|at present|we|i|mainly|have|has|already|completed(?: the)?|plan to|need to)\b[\s,:]*/i;
  while (englishFiller.test(source)) source = source.replace(englishFiller, "");
  source = source
    .replace(/^已经(?=完成)/, "")
    .replace(/^完成(?!不|得|率|度|量|状态|情况|标准|条件|时间|进度|与否|了吗|了么|吗|么|没有|没|否)了?/, "")
    .replace(/^确定好?/, "确定")
    .replace(/(?:的)?相关(?:的)?(?=实现|工作|调研|测试|验证|分析)/g, "")
    .replace(/(?:进行|开展)(?:了)?(?=调研|测试|验证|分析|整理|讨论|评估)/g, "")
    .replace(/(?:的)?(?:工作|事宜)[。！!]?$/, "")
    .replace(/的(?=初步|需求|实现|呈现|调研)/g, "")
    .replace(/以后/g, "后")
    .replace(/一下/g, "");
  const limit = /\p{Script=Han}/u.test(source) ? 24 : 56;
  const alternatives =
    /^(.{1,18}?)[，,:：]\s*(?:是|到底是)?(?:针对|选择|采用)?(.+?)还是(?:偏|选择|采用)?(.+?)(?:[，,。?？]|$)/.exec(
      source,
    );
  const directChoice =
    !alternatives && /[?？]$|是否|确定|选择/.test(source)
      ? /^(.+?)还是(?:偏|选择|采用)?(.+?)(?:[，,。?？]|$)/.exec(source)
      : null;
  if (alternatives || directChoice) {
    const topic = alternatives ? shortPhrase(alternatives[1].replace(/^确定/, ""), limit - 7) : "";
    const left = (alternatives?.[2] ?? directChoice![1].replace(/^确定(?:是)?/, "")).replace(/的/g, "");
    const right = (alternatives?.[3] ?? directChoice![2]).replace(/的/g, "");
    const available = Math.max(4, limit - [...topic].length - (topic ? 3 : 2));
    const firstBudget =
      [...left].length + [...right].length <= available
        ? [...left].length
        : Math.max(2, Math.min([...left].length, Math.floor(available / 2)));
    const secondBudget = available - firstBudget;
    return `${topic ? `${topic}：` : ""}${alternativeKeywords(left, firstBudget)}还是${alternativeKeywords(right, secondBudget)}`;
  }
  const clauses = source
    .split(/[\n。；;，,]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  let result = clauses[0] ?? source;
  const constraint = clauses
    .slice(1)
    .find((part) =>
      /^(?:但(?:是)?|不过|然而)|尚未|仍未|不能|无法|是否|能否|还没|\b(?:but|not|never|whether|cannot|can't)\b/i.test(
        part,
      ),
    );
  if (constraint) {
    const key = constraint.replace(/^(?:但(?:是)?|不过|然而|but\s+)[，,\s]*/i, "");
    const keyBudget = Math.min([...key].length, Math.floor(limit * 0.6));
    result = `${shortPhrase(result, limit - keyBudget - 1)}；${shortPhrase(key, keyBudget)}`;
  }
  return shortPhrase(result.replace(/[。！!]$/, "") || original, limit);
}

function imageLabel(image: RecordLink): string {
  let name = image.label || image.href.split("/").at(-1) || "";
  try {
    name = decodeURIComponent(name);
  } catch {
    return name;
  }
  return name;
}

function referenceKey(link: RecordLink): string {
  return JSON.stringify([link.href, link.label]);
}

function uniqueLinks(links: RecordLink[]): RecordLink[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = referenceKey(link);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function markdownLines(markdown: string): { lines: string[]; newline: string } {
  return { lines: markdown.split(/\r?\n/), newline: markdown.includes("\r\n") ? "\r\n" : "\n" };
}

function contentLines(lines: string[]): boolean[] {
  let fence: string | undefined;
  let frontmatter = false;
  return lines.map((line, index) => {
    if (index === 0 && line.replace(/^\uFEFF/, "") === "---") {
      frontmatter = true;
      return false;
    }
    if (frontmatter) {
      if (/^(---|\.\.\.)\s*$/.test(line)) frontmatter = false;
      return false;
    }
    const marker = /^[ \t]*(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim())
        fence = undefined;
      return false;
    }
    return !fence;
  });
}

/**
 * 提炼标题用的内容：第一行末尾挂着的那几个链接的名字不算（「关联当前内容」加的链接就挂在那里），
 * 不然标题会变成「对比了两种取法 演示白板.prg」。整行只有链接的不动。
 */
function withoutTrailingLinks(item: RecordItem): string {
  const [first, ...rest] = item.text.split("\n");
  let head = first.trimEnd();
  for (const link of item.links.toReversed()) {
    const label = link.label.trim();
    if (label && head.endsWith(label)) head = head.slice(0, -label.length).trimEnd();
  }
  return head ? [head, ...rest].join("\n") : item.text;
}

interface RecordSource {
  record: NodeRecord;
  /** 每条事项占文件里的哪几行 */
  sourceRows: Map<string, number[]>;
  /** 一级、二级标题各在哪一行、是哪一节；不认得的标题 section 是 undefined */
  headings: { row: number; section: SourceSection | undefined }[];
}

function parseRecordSource(record: StoredRecord): RecordSource {
  const { lines } = markdownLines(record.markdown);
  const items: RecordItem[] = [];
  const links: RecordLink[] = [];
  const headings: RecordSource["headings"] = [];
  let section: SourceSection | undefined;
  const sourceRows = new Map<string, number[]>();
  let previous: { item: RecordItem; indent: number; blankLines: number[] } | undefined;
  const visible = contentLines(lines);
  lines.forEach((line, index) => {
    const indentation = /^[ \t]*/.exec(line)![0].length;
    if (!visible[index]) {
      if (previous && indentation > previous.indent) {
        previous.item.text += `${"\n".repeat(previous.blankLines.length + 1)}${line.slice(Math.min(indentation, previous.indent + 2))}`;
        sourceRows.get(previous.item.id)!.push(...previous.blankLines, index);
        previous.blankLines = [];
      }
      return;
    }
    const heading = /^#{1,2}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      section = Object.hasOwn(sourceSections, heading[1])
        ? sourceSections[heading[1] as keyof typeof sourceSections]
        : undefined;
      headings.push({ row: index, section });
      previous = undefined;
      return;
    }
    const found = inlineLinks(line);
    const images = inlineImages(line);
    links.push(...found, ...images);
    if (!section) return;
    if (!line.trim()) {
      if (previous) previous.blankLines.push(index);
      return;
    }
    const bullet = itemLine.exec(line);
    const detail = bullet?.[3] ?? line;
    const explicit = titledDetail.exec(detail);
    const text = visibleText(explicit?.[2] ?? detail);
    const imageOnly = images.length > 0 && !text && !explicit;
    if (previous && (indentation > previous.indent || imageOnly)) {
      previous.item.links.push(...found);
      previous.item.images!.push(...images);
      previous.item.tags.push(...tagsIn(line));
      if (!imageOnly) {
        const continuation = visibleText(line.slice(Math.min(indentation, previous.indent + 2)), false);
        previous.item.text += `${"\n".repeat(previous.blankLines.length + 1)}${continuation}`;
      }
      sourceRows.get(previous.item.id)!.push(...previous.blankLines, index);
      previous.blankLines = [];
      return;
    }
    if (/^\s*(?:>|#|<!--|\|)/.test(line)) return;
    if (!text && !images.length && !explicit) return;
    const checked = bullet?.[2] ? bullet[2].toLowerCase() === "x" : undefined;
    const kind: RecordKind =
      section === "note" || (section === "legacyNotes" && checked === undefined) ? "note" : "task";
    const item: RecordItem = {
      id: `line:${index}`,
      kind,
      text,
      summary: explicit ? plainTitle(explicit[1]) : undefined,
      done: kind === "task" && (checked ?? section === "legacyDone"),
      tags: tagsIn(line),
      links: found,
      images,
    };
    items.push(item);
    sourceRows.set(item.id, [index]);
    previous = { item, indent: indentation, blankLines: [] };
  });
  items.forEach((item) => {
    item.summary ??=
      summarizeRecordItem(withoutTrailingLinks(item)) || (item.images?.[0] ? imageLabel(item.images[0]) : "");
    item.tags = [...new Set(item.tags)];
    item.links = uniqueLinks(item.links);
    item.images = uniqueLinks(item.images ?? []);
  });
  return { record: { ...record, items, links: uniqueLinks(links) }, sourceRows, headings };
}

/** 这一条是不是自己写了标题（「**标题** — 内容」）。不是的话，显示的标题是从内容里提炼出来的，文件里并没有 */
export function hasOwnTitle(record: NodeRecord, itemId: string): boolean {
  const line = markdownLines(record.markdown).lines[Number(itemId.slice("line:".length))] ?? "";
  return titledDetail.test(itemLine.exec(line)?.[3] ?? line);
}

/**
 * 记录面板里一条事项怎么显示：标题一行，下面是其余的内容。
 * 自己写了标题的：标题就是它，内容全显示。没写标题的：第一行当标题，其余几行是内容——
 * 不用提炼出来的短标题，免得下面把同一句话再显示一遍。
 * 只是用来挂链接的字不算内容（第一行行尾的链接名、整行只有链接名的行），链接由界面另外列在下面。
 */
export function displayRecordItem(record: NodeRecord, item: RecordItem): { title: string; detail: string } {
  const labels = item.links
    .map((link) => link.label.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const onlyLabels = (line: string) => {
    if (!line.trim() || !labels.length) return false;
    let rest = line;
    for (const label of labels) rest = rest.split(label).join("");
    return !rest.trim();
  };
  const lines = withoutTrailingLinks(item)
    .split("\n")
    .filter((line) => !onlyLabels(line));
  const summary = item.summary ?? "";
  if (hasOwnTitle(record, item.id)) {
    const detail = lines.join("\n").trim();
    return { title: summary, detail: detail === summary ? "" : detail };
  }
  const first = lines.findIndex((line) => line.trim());
  if (first < 0) return { title: summary, detail: "" };
  return {
    title: lines[first].trim(),
    detail: lines
      .slice(first + 1)
      .join("\n")
      .trim(),
  };
}

/** Unknown sections and prose remain in the original Markdown; the panel is only a concise view. */
export function parseNodeRecord(record: StoredRecord): NodeRecord {
  return parseRecordSource(record).record;
}

/** 读一份记录；文件还没有给 null。name 不给就是「进行中」 */
export async function loadNodeRecord(
  root: string,
  name = CURRENT_RECORD,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord | null> {
  const markdown = await io.read(under(root, recordPath(name)));
  return markdown === undefined ? null : parseNodeRecord(stored(name, markdown));
}

/** 封存过的那些节点的名字，最近的在前（名字以日期开头，按名字倒着排就是时间顺序） */
export async function listSealedRecords(root: string, io: RecordFiles = desktopFiles): Promise<string[]> {
  return (await io.names(under(root, RECORD_DIRECTORY)))
    .filter((file) => /\.md$/i.test(file))
    .map((file) => file.replace(/\.md$/i, ""))
    .filter((name) => name !== CURRENT_RECORD)
    .sort()
    .reverse();
}

/** 读一份记录，没有就照模板建一份 */
export async function ensureNodeRecord(
  root: string,
  name = CURRENT_RECORD,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  const existing = await loadNodeRecord(root, name, io);
  if (existing) return existing;
  try {
    return await saveRecordMarkdown(root, { ...stored(name, "", ""), items: [], links: [] }, recordTemplate(name), io);
  } catch (error) {
    if (error instanceof Error && error.message === "nodeRecord.conflict") {
      const concurrent = await loadNodeRecord(root, name, io);
      if (concurrent) return concurrent;
    }
    throw error;
  }
}

/**
 * 把改好的 Markdown 存回去。record 是改之前读到的那一份：存之前再读一遍文件，
 * 内容和当时不一样了（别处改过、在 Obsidian 里改过）就抛 nodeRecord.conflict，不覆盖。
 * 「进行中」那一份还是旧的四节时，趁这次写并成两节；封存的旧文件不动。
 */
export function saveRecordMarkdown(
  root: string,
  record: NodeRecord,
  changed: string,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  return trackRecordWrite(
    (async () => {
      if (record.path !== recordPath(record.name)) throw new Error("nodeRecord.invalidPath");
      const markdown = record.name === CURRENT_RECORD ? upgradeRecordMarkdown(changed) : changed;
      const path = under(root, record.path);
      const write = async () => {
        const current = await io.read(path);
        if ((current === undefined ? "" : fingerprint(current)) !== record.revision) {
          throw new Error("nodeRecord.conflict");
        }
        await io.write(path, markdown);
      };
      await (io.guard ? io.guard(path, write) : write());
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(NODE_RECORD_CHANGED_EVENT, { detail: { root, name: record.name } }));
      }
      return parseNodeRecord(stored(record.name, markdown));
    })(),
  );
}

export function appendRecordMarkdown(
  markdown: string,
  kind: RecordKind,
  text: string,
  link?: RecordLink,
  options?: RecordItemOptions,
): string {
  const content = text.replace(/\r\n?/g, "\n");
  if (!content.trim() && !options?.summary?.trim() && !options?.images?.length && !link && !options?.links?.length)
    return markdown;
  const references = uniqueLinks([...(link ? [link] : []), ...(options?.links ?? [])]);
  const reference = references.length ? ` ${references.map(markdownReference).join(" ")}` : "";
  // 任务带勾选框，备注不带
  const checkbox = kind === "task" ? `[${options?.done ? "x" : " "}] ` : "";
  const summary =
    options?.summary?.trim() || (!content.trim() && options?.images?.[0] ? imageLabel(options.images[0]) : "");
  const detailLines = content.split("\n");
  const title = summary ? `**${titleMarkdown(summary)}** — ` : "";
  return insertIntoSection(markdown, `## ${titles[kind]}`, [
    `- ${checkbox}${title}${detailLines[0]}${reference}`,
    ...detailLines.slice(1).map((line) => `  ${line}`),
    ...(options?.images ?? []).map((image) => `  !${markdownReference(image)}`),
  ]);
}

/** 任务的第一行没有勾选框就补上；有的原样不动 */
function withCheckbox(line: string, done: boolean): string {
  const bullet = itemLine.exec(line);
  const box = `[${done ? "x" : " "}] `;
  if (!bullet) return `- ${box}${line.trim()}`;
  return bullet[2] === undefined ? `${bullet[1]}${box}${bullet[3]}` : line;
}

/**
 * 旧的四节（进展、待办、问题与决定、下一步）并成「任务」「备注」两节；没有旧的小节就原样返回。
 * 每条的原文不动，只给没有勾选框的任务补上勾选框（不补的话「进展」里的会被读成没完成）。
 * 四节以外的东西照旧留着：开头的属性和标题、别的小节原样接在后面，夹在四节里的零散的字归到「其他」。
 */
export function upgradeRecordMarkdown(markdown: string): string {
  const source = parseRecordSource(stored(CURRENT_RECORD, markdown));
  if (!source.headings.some((heading) => isLegacy(heading.section))) return markdown;
  const { lines, newline } = markdownLines(markdown);
  const known = source.headings.filter((heading) => heading.section);
  const blocks: Record<RecordKind, string[]> = { task: [], note: [] };
  const owned = new Set<number>();
  for (const item of source.record.items) {
    const rows = source.sourceRows.get(item.id)!;
    rows.forEach((row) => owned.add(row));
    const block = rows.map((row) => lines[row]);
    blocks[item.kind].push(...(item.kind === "task" ? [withCheckbox(block[0], item.done), ...block.slice(1)] : block));
  }
  // 第一个认得的小节之前的原样留在最前；之后的每一行看它上面最近的标题：认得的小节里剩下的是零散的字，别的小节整段留着
  const head = lines.slice(0, known[0].row);
  const loose: string[] = [];
  const rest: string[] = [];
  let inKnown = true;
  for (let row = known[0].row; row < lines.length; row++) {
    const heading = source.headings.find((candidate) => candidate.row === row);
    if (heading) inKnown = !!heading.section;
    if (heading?.section || owned.has(row)) continue;
    if (!inKnown) rest.push(lines[row]);
    else if (lines[row].trim()) loose.push(lines[row]);
  }
  const trimmed = (part: string[]) => {
    const kept = [...part];
    while (kept.length > 0 && !kept.at(-1)!.trim()) kept.pop();
    while (kept.length > 0 && !kept[0].trim()) kept.shift();
    return kept;
  };
  const out = trimmed(head);
  for (const kind of RECORD_KINDS) {
    if (out.length > 0) out.push("");
    out.push(`## ${titles[kind]}`, ...(blocks[kind].length > 0 ? ["", ...blocks[kind]] : []));
  }
  const tail = trimmed(rest);
  if (tail.length > 0) out.push("", ...tail);
  out.push("");
  const upgraded = out.join(newline);
  return loose.length > 0 ? insertIntoSection(upgraded, `## ${LOOSE_TITLE}`, loose) : upgraded;
}

/** 把几行加到某一节的末尾；这一节还没有就在文末新开 */
function insertIntoSection(markdown: string, heading: string, itemLines: string[]): string {
  const { lines, newline } = markdownLines(markdown);
  const visible = contentLines(lines);
  let start = lines.findIndex((line, index) => visible[index] && line.trim() === heading);
  if (start < 0) {
    while (lines.length > 0 && !lines.at(-1)!.trim()) lines.pop();
    if (lines.length > 0) lines.push("");
    lines.push(heading, "");
    start = lines.length - 2;
  }
  let end = lines.findIndex((line, index) => index > start && visible[index] && /^#{1,2}\s/.test(line));
  if (end < 0) end = lines.length;
  while (end > start + 1 && !lines[end - 1].trim()) end--;
  // 标题和第一条之间、最后一条和下一节之间各空一行；文件以换行结尾
  const before = end === start + 1 ? [""] : [];
  const after = end === lines.length ? [""] : lines[end].trim() ? [""] : [];
  lines.splice(end, 0, ...before, ...itemLines, ...after);
  return lines.join(newline);
}

function markdownReference(link: RecordLink): string {
  return `[${link.label.replace(/[[\]\\\r\n]/g, " ").trim()}](<${link.href.replace(/[<>\r\n]/g, encodeURIComponent)}>)`;
}

interface ReferenceToken {
  start: number;
  end: number;
  image: boolean;
  link: RecordLink;
}

function referenceTokens(line: string): ReferenceToken[] {
  // Keep offsets aligned with the source while leaving inline code completely alone.
  const source = maskInlineCode(line);
  const tokens: ReferenceToken[] = [];
  for (const match of source.matchAll(/(!?)\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)/g)) {
    tokens.push({
      start: match.index,
      end: match.index + match[0].length,
      image: !!match[1],
      link: { label: match[2], href: match[3] ?? match[4] },
    });
  }
  for (const match of source.matchAll(/(!?)\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g)) {
    tokens.push({
      start: match.index,
      end: match.index + match[0].length,
      image: !!match[1],
      link: { label: match[3] ?? (match[1] ? match[2].split("/").at(-1)! : match[2]), href: match[2] },
    });
  }
  return tokens.sort((a, b) => a.start - b.start);
}

function sameReferences(a: RecordLink[], b: RecordLink[]): boolean {
  const left = uniqueLinks(a);
  const right = uniqueLinks(b);
  return (
    left.length === right.length &&
    left.every((link) => right.some((other) => other.href === link.href && other.label === link.label))
  );
}

function validateUpdatedReferences(record: NodeRecord, item: RecordItem, update: RecordItemUpdate): void {
  for (const link of update.links) {
    if (!item.links.some((old) => old.href === link.href) && !resolveRecordLinkPath(record.path, link.href))
      throw new Error("nodeRecord.unsafeLink");
  }
  for (const image of update.images) {
    if (item.images?.some((old) => old.href === image.href)) continue;
    const path = resolveRecordLinkPath(record.path, image.href)?.path;
    if (!path || !/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(path)) throw new Error("nodeRecord.unsafeLink");
  }
}

function replaceSummaryLine(line: string, summary: string): string {
  const bullet = itemLine.exec(line);
  const prefix = bullet?.[1] ?? "";
  const body = bullet?.[3] ?? line;
  const explicit = titledDetail.exec(body);
  const title = titleMarkdown(summary);
  if (explicit && title) return `${prefix}**${title}**${body.slice(explicit[1].length + 4)}`;
  return `${prefix}${title ? `**${title}** — ` : ""}${explicit?.[2] ?? body}`;
}

function replaceReferences(
  line: string,
  links: RecordLink[],
  images: RecordLink[],
  seenLinks: Set<string>,
  seenImages: Set<string>,
  original?: { links: RecordLink[]; images: RecordLink[] },
): string {
  let result = line;
  for (const token of referenceTokens(line).reverse()) {
    const key = referenceKey(token.link);
    const oldReferences = original?.[token.image ? "images" : "links"] ?? [];
    const desired = token.image ? images : links;
    const previous = oldReferences.find((link) => referenceKey(link) === key);
    let retained = desired.find((link) => referenceKey(link) === key);
    if (previous && !retained) {
      // A single removed alias paired with a single new alias for the same file is
      // an unambiguous rename. Several unmatched aliases remain explicit remove/add operations.
      const removed = oldReferences.filter(
        (old) => old.href === token.link.href && !desired.some((next) => referenceKey(next) === referenceKey(old)),
      );
      const added = desired.filter(
        (next) =>
          next.href === token.link.href && !oldReferences.some((old) => referenceKey(old) === referenceKey(next)),
      );
      if (removed.length === 1 && added.length === 1) retained = added[0];
    }
    if (original && !previous) {
      if (retained) (token.image ? seenImages : seenLinks).add(referenceKey(retained));
      continue;
    }
    let replacement: string;
    if (retained) {
      (token.image ? seenImages : seenLinks).add(referenceKey(retained));
      replacement =
        referenceKey(retained) === key
          ? line.slice(token.start, token.end)
          : `${token.image ? "!" : ""}${markdownReference(retained)}`;
    } else {
      // Removing an inline link does not remove words from the user's sentence.
      replacement = token.image ? "" : token.link.label;
    }
    result = result.slice(0, token.start) + replacement + result.slice(token.end);
  }
  return result;
}

function patchRecordRows(
  markdown: string,
  replacements: Map<number, string | null>,
  insertion?: { after: number; lines: string[] },
): string {
  const { newline } = markdownLines(markdown);
  const rawLines = markdown.match(/[^\n]*(?:\n|$)/g)?.filter(Boolean) ?? [];
  return rawLines
    .map((raw, index) => {
      const ending = raw.endsWith("\r\n") ? "\r\n" : raw.endsWith("\n") ? "\n" : "";
      const replacement = replacements.get(index);
      let result = replacement === null ? "" : replacement === undefined ? raw : replacement + ending;
      if (insertion?.after === index && insertion.lines.length) {
        if (result && !result.endsWith("\n")) result += newline;
        result += insertion.lines.join(newline) + (ending || index < rawLines.length - 1 ? newline : "");
      }
      return result;
    })
    .join("");
}

/** Apply edits to the record captured when editing began, never to a later record with the same line number. */
export function updateRecordMarkdownItem(record: NodeRecord, itemId: string, update: RecordItemUpdate): string {
  const parsed = parseRecordSource(record);
  const item = parsed.record.items.find((candidate) => candidate.id === itemId);
  const baseItem = record.items.find((candidate) => candidate.id === itemId);
  const owned = parsed.sourceRows.get(itemId);
  if (
    !item ||
    !baseItem ||
    !owned ||
    item.text !== baseItem.text ||
    item.summary !== baseItem.summary ||
    item.done !== baseItem.done ||
    item.kind !== baseItem.kind ||
    !sameReferences(item.links, baseItem.links) ||
    !sameReferences(item.images ?? [], baseItem.images ?? [])
  ) {
    throw new Error("nodeRecord.conflict");
  }
  const normalized: RecordItemUpdate = {
    summary: update.summary.replace(/[\r\n]+/g, " ").trim(),
    text: update.text.replace(/\r\n?/g, "\n"),
    links: uniqueLinks(update.links),
    images: uniqueLinks(update.images),
  };
  if (
    normalized.text === item.text &&
    normalized.summary === (item.summary ?? "") &&
    sameReferences(normalized.links, item.links) &&
    sameReferences(normalized.images, item.images ?? [])
  )
    return record.markdown;
  if (!normalized.summary && !normalized.text.trim() && !normalized.links.length && !normalized.images.length)
    throw new Error("nodeRecord.emptyItem");
  const titleReferences = referenceTokens(normalized.summary);
  validateUpdatedReferences(record, item, {
    ...normalized,
    links: [...normalized.links, ...titleReferences.filter((token) => !token.image).map((token) => token.link)],
    images: [...normalized.images, ...titleReferences.filter((token) => token.image).map((token) => token.link)],
  });
  const { lines, newline } = markdownLines(record.markdown);
  const first = owned[0];
  const last = owned.at(-1)!;
  const indentation = /^[ \t]*/.exec(lines[first])![0];
  const continuation = `${indentation}  `;
  const changes = new Map<number, string | null>();
  const seenLinks = new Set<string>();
  const seenImages = new Set<string>();
  const additions = () => [
    ...normalized.links
      .filter((link) => !seenLinks.has(referenceKey(link)))
      .map((link) => `${continuation}${markdownReference(link)}`),
    ...normalized.images
      .filter((image) => !seenImages.has(referenceKey(image)))
      .map((image) => `${continuation}!${markdownReference(image)}`),
  ];
  if (normalized.text === item.text) {
    const visible = contentLines(lines);
    for (const row of owned) {
      if (!visible[row]) continue;
      let line = lines[row];
      if (row === first && (normalized.summary !== (item.summary ?? "") || !item.text))
        line = replaceSummaryLine(line, normalized.summary || item.summary || "");
      line = replaceReferences(line, normalized.links, normalized.images, seenLinks, seenImages, {
        links: item.links,
        images: item.images ?? [],
      });
      if (line !== lines[row]) changes.set(row, line);
    }
    const openCodeFence = !contentLines([...lines.slice(0, last + 1), "record-item-end"]).at(-1);
    return patchRecordRows(record.markdown, changes, { after: openCodeFence ? first : last, lines: additions() });
  }
  // A deliberate detail edit rewrites only this item's owned rows. Unowned comments,
  // front matter and adjacent entries keep their original bytes and line endings.
  const originalPrefix = itemLine.exec(lines[first])?.[1];
  const prefix = originalPrefix ?? `${indentation}- ${item.kind === "note" ? "" : `[${item.done ? "x" : " "}] `}`;
  const detailLines = normalized.text.split("\n");
  const visible = contentLines(detailLines);
  const typed = detailLines.flatMap((line, index) => (visible[index] ? referenceTokens(line) : []));
  validateUpdatedReferences(record, item, {
    ...normalized,
    links: [...normalized.links, ...typed.filter((token) => !token.image).map((token) => token.link)],
    images: [...normalized.images, ...typed.filter((token) => token.image).map((token) => token.link)],
  });
  const rewritten = detailLines.map((line, index) =>
    visible[index]
      ? replaceReferences(line, normalized.links, normalized.images, seenLinks, seenImages, {
          links: item.links,
          images: item.images ?? [],
        })
      : line,
  );
  const summary =
    normalized.summary ||
    (!normalized.text.trim() ? item.summary || imageLabel(normalized.images[0] ?? normalized.links[0]) : "");
  const attachmentLines = additions();
  const openCodeFence = !contentLines([...detailLines, "record-item-end"]).at(-1);
  const content = [
    `${prefix}${summary ? `**${titleMarkdown(summary)}** — ` : ""}${rewritten[0]}`,
    ...(openCodeFence ? attachmentLines : []),
    ...rewritten.slice(1).map((line) => `${continuation}${line}`),
    ...(openCodeFence ? [] : attachmentLines),
  ];
  changes.set(first, content.join(newline));
  owned.slice(1).forEach((row) => changes.set(row, null));
  return patchRecordRows(record.markdown, changes);
}

export async function updateRecordItem(
  root: string,
  record: NodeRecord,
  itemId: string,
  update: RecordItemUpdate,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  const markdown = updateRecordMarkdownItem(record, itemId, update);
  if (markdown === record.markdown) return record;
  return saveRecordMarkdown(root, record, markdown, io);
}

export function toggleRecordMarkdown(record: NodeRecord, itemId: string, done: boolean): string {
  const item = parseNodeRecord(record).items.find((candidate) => candidate.id === itemId);
  if (!item) throw new Error("nodeRecord.conflict");
  const { lines, newline } = markdownLines(record.markdown);
  const index = Number(itemId.slice("line:".length));
  const line = lines[index];
  const checkbox = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)\[[ xX]\]/;
  if (checkbox.test(line)) lines[index] = line.replace(checkbox, `$1[${done ? "x" : " "}]`);
  else {
    const bullet = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+)(.*)$/.exec(line);
    lines[index] = bullet ? `${bullet[1]}[${done ? "x" : " "}] ${bullet[2]}` : `- [${done ? "x" : " "}] ${line}`;
  }
  return lines.join(newline);
}

export async function appendRecordItem(
  root: string,
  record: NodeRecord,
  kind: RecordKind,
  text: string,
  link?: RecordLink,
  options?: RecordItemOptions,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  for (const reference of [...(link ? [link] : []), ...(options?.links ?? [])]) {
    if (!resolveRecordLinkPath(record.path, reference.href)) throw new Error("nodeRecord.unsafeLink");
  }
  for (const image of options?.images ?? []) {
    const resolved = resolveRecordLinkPath(record.path, image.href);
    if (!resolved || !/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(resolved.path)) throw new Error("nodeRecord.unsafeLink");
  }
  return saveRecordMarkdown(root, record, appendRecordMarkdown(record.markdown, kind, text, link, options), io);
}

export function updateRecordMarkdownSummary(record: NodeRecord, itemId: string, summary: string): string {
  const item = parseNodeRecord(record).items.find((candidate) => candidate.id === itemId);
  if (!item) throw new Error("nodeRecord.conflict");
  const { lines, newline } = markdownLines(record.markdown);
  const index = Number(itemId.slice("line:".length));
  const bullet = itemLine.exec(lines[index]);
  const prefix = bullet?.[1] ?? "";
  const body = bullet?.[3] ?? lines[index];
  const explicit = titledDetail.exec(body);
  const originalDetail = explicit?.[2] ?? body;
  const title = titleMarkdown(summary);
  lines[index] =
    explicit && title
      ? `${prefix}**${title}**${body.slice(explicit[1].length + 4)}`
      : `${prefix}${title ? `**${title}** — ` : ""}${originalDetail}`;
  return lines.join(newline);
}

export function updateRecordItemSummary(
  root: string,
  record: NodeRecord,
  itemId: string,
  summary: string,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  return saveRecordMarkdown(root, record, updateRecordMarkdownSummary(record, itemId, summary), io);
}

export function setRecordItemDone(
  root: string,
  record: NodeRecord,
  itemId: string,
  done: boolean,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord> {
  return saveRecordMarkdown(root, record, toggleRecordMarkdown(record, itemId, done), io);
}

/** 清单的一组里显示哪些 */
export function groupItems(record: NodeRecord | null, group: RecordGroup): RecordItem[] {
  return (record?.items ?? []).filter(
    (item) => group === (item.kind === "note" ? "note" : item.done ? "finished" : "open"),
  );
}

// —— 阶段总结时封存 ——

// 认「同一条」看内容；自动提炼出来的标题不在文件里，不能拿来认。只有标题、没有内容的才看标题
export const recordItemKey = (item: RecordItem) => {
  const text = item.text.replace(/\s+/g, " ").trim();
  return text || `标题：${(item.summary ?? "").trim()}`;
};

/**
 * 做阶段总结时，手填的记录怎么分：
 *   sealed 是封存进这个阶段的那一份——第一次总结就是「进行中」的全部内容；
 *          同一个阶段再总结（before 是上一次封存的），按事项逐条补：原来有的更新勾没勾，新记的加进去，不丢不重复。
 *   next   是新的「进行中」——未完成的任务带过去；已完成的任务和备注留在封存里。
 * 认「同一条」看的是内容，不看它在哪一节（旧文件里「下一步」的带过去以后是在「任务」里）。
 */
export function sealMarkdown(
  current: string,
  before: string | undefined,
  title: string,
): { sealed: string; next: string } {
  const source = parseRecordSource(stored(CURRENT_RECORD, current));
  const { lines, newline } = markdownLines(current);
  const rowsOf = (item: RecordItem) => source.sourceRows.get(item.id)!;
  // 写进「任务」一节的都带勾选框：旧文件里「进展」「下一步」的可能没有
  const blockOf = (item: RecordItem) => {
    const block = rowsOf(item).map((row) => lines[row]);
    return item.kind === "task" ? [withCheckbox(block[0], item.done), ...block.slice(1)] : block;
  };
  const { items } = source.record;

  let sealed: string;
  if (before === undefined) {
    const heading = lines.findIndex((line) => line.trim() === recordHeading(CURRENT_RECORD));
    sealed = heading < 0 ? current : lines.with(heading, recordHeading(title)).join(newline);
  } else {
    sealed = before;
    for (const item of items) {
      const known = parseNodeRecord(stored(title, sealed));
      const same = known.items.find((candidate) => recordItemKey(candidate) === recordItemKey(item));
      if (!same) sealed = insertIntoSection(sealed, `## ${titles[item.kind]}`, blockOf(item));
      else if (same.done !== item.done) sealed = toggleRecordMarkdown(known, same.id, item.done);
    }
    // 不属于哪一条事项的零散的字：归到「其他」一节，免得换新的一份时丢掉
    const owned = new Set(items.flatMap(rowsOf));
    const visible = contentLines(lines);
    const headings = new Set([
      recordHeading(CURRENT_RECORD),
      ...Object.keys(sourceSections).map((name) => `## ${name}`),
    ]);
    const loose = lines.filter(
      (line, row) => visible[row] && !owned.has(row) && line.trim() !== "" && !headings.has(line.trim()),
    );
    const kept = new Set(markdownLines(sealed).lines.map((line) => line.trim()));
    const fresh = loose.filter((line) => !kept.has(line.trim()));
    // 自己带着小标题的照原样接在文末，没有的归到「其他」
    if (fresh.length > 0) {
      sealed = /^#{1,6}\s/.test(fresh[0])
        ? `${sealed.replace(/\s+$/, "")}${newline}${newline}${fresh.join(newline)}${newline}`
        : insertIntoSection(sealed, `## ${LOOSE_TITLE}`, fresh);
    }
  }

  let next = recordTemplate(CURRENT_RECORD);
  // 同一句话记了两遍的：带过去一条就够
  const carried = new Set<string>();
  for (const item of items) {
    if (item.kind !== "task" || item.done) continue;
    const key = recordItemKey(item);
    if (carried.has(key)) continue;
    carried.add(key);
    next = insertIntoSection(next, `## ${titles.task}`, blockOf(item));
  }
  return { sealed, next };
}

/**
 * 这个节点现在定格的话，封存的那份里会有哪些事项。只算、不写文件，整理时列清单用。
 * current 是「进行中」，before 是这个节点今天已经封存过的那一份；两份都没有东西给 undefined。
 */
export function previewSealed(
  current: NodeRecord | null,
  before: NodeRecord | null,
  title: string,
): NodeRecord | undefined {
  if (!current || current.items.length === 0) return before ?? undefined;
  return parseNodeRecord(stored(title, sealMarkdown(current.markdown, before?.markdown, title).sealed));
}

/**
 * 定格一个节点以后调：把「进行中」封存成这个节点的那一份，换上新的「进行中」。
 * 「进行中」里一条事项都没有时什么都不做。返回封存的那份；没封存给 undefined。
 * 先写封存的、再换「进行中」：第二步没成的话东西都还在，下次定格会接着补，不会丢。
 */
export function sealNodeRecord(
  root: string,
  title: string,
  io: RecordFiles = desktopFiles,
): Promise<NodeRecord | undefined> {
  return trackRecordWrite(
    (async () => {
      const current = await loadNodeRecord(root, CURRENT_RECORD, io);
      if (!current || current.items.length === 0) return undefined;
      const before = await loadNodeRecord(root, title, io);
      const { sealed, next } = sealMarkdown(current.markdown, before?.markdown, title);
      const saved = await saveRecordMarkdown(
        root,
        before ?? { ...stored(title, "", ""), items: [], links: [] },
        sealed,
        io,
      );
      await saveRecordMarkdown(root, current, next, io);
      return saved;
    })(),
  );
}

/** Resolve only an exact, note-relative path; never scan the project for similarly named files. */
export function resolveRecordLinkPath(
  recordPath: string,
  href: string,
): { path: string; fragment?: string } | undefined {
  const source = href.trim();
  const hash = source.indexOf("#");
  let target: string;
  let fragment: string | undefined;
  try {
    target = decodeURIComponent(hash < 0 ? source : source.slice(0, hash));
    fragment = hash < 0 ? undefined : decodeURIComponent(source.slice(hash + 1));
  } catch {
    return undefined;
  }
  const hasControl = (value: string) =>
    [...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
  if (
    !source ||
    /^[\\/]/.test(target) ||
    /[\\:]/.test(target) ||
    hasControl(target) ||
    (fragment && hasControl(fragment))
  )
    return undefined;
  const parts = recordPath.split("/");
  if (target) {
    parts.pop();
    for (const part of target.split("/")) {
      if (part === "." || part === "") continue;
      if (part === "..") {
        if (!parts.length) return undefined;
        parts.pop();
      } else {
        if (/[<>"|?*]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part))
          return undefined;
        parts.push(part);
      }
    }
  }
  if (!parts.length || parts.some((part) => !part || part === "." || part === "..")) return undefined;
  return { path: parts.join("/"), ...(fragment ? { fragment } : {}) };
}

/** Display text only: use the original href, never this label, when navigating. */
export function displayRecordLink(recordPath: string, href: string): string {
  const resolved = resolveRecordLinkPath(recordPath, href);
  if (!resolved) {
    try {
      return decodeURIComponent(href);
    } catch {
      return href;
    }
  }
  if (!resolved.fragment) return resolved.path;
  const page = /^page=(\d+)$/i.exec(resolved.fragment);
  if (page) return `${resolved.path} · 第 ${Number(page[1])} 页`;
  const node = /^node=(.+)$/.exec(resolved.fragment);
  return `${resolved.path} · ${node ? `节点 ${node[1]}` : `#${resolved.fragment}`}`;
}

export async function resolveRecordLink(
  root: string,
  record: NodeRecord,
  link: RecordLink,
): Promise<{ path: string; relativePath: string; fragment?: string }> {
  const resolved = resolveRecordLinkPath(record.path, link.href);
  if (!resolved) throw new Error("nodeRecord.unsafeLink");
  const [{ ResearchFolder }, { exists }] = await Promise.all([
    import("./ResearchFolder"),
    import("@tauri-apps/plugin-fs"),
  ]);
  // 只认项目文件夹里面、真的在的文件
  const path = ResearchFolder.toAbsolute(resolved.path, root);
  if (!ResearchFolder.isInside(path, root) || !(await exists(path))) throw new Error("nodeRecord.fileNotFound");
  return { path, relativePath: resolved.path, fragment: resolved.fragment };
}

export async function openRecordLink(root: string, record: NodeRecord, link: RecordLink): Promise<void> {
  const { path, relativePath, fragment } = await resolveRecordLink(root, record, link);
  if (/\.prg$/i.test(path)) {
    // 白板和卡片走报告链接的那条路：打开白板、镜头对到卡片，卡片不在了会提示
    const [{ recordLink }, { followReportLink }] = await Promise.all([
      import("./ReportTools"),
      import("./ReportLinks"),
    ]);
    const card = fragment?.startsWith("node=") ? fragment.slice("node=".length) : undefined;
    await followReportLink(recordLink(root, { board: relativePath, ...(card && { card }) })!);
    return;
  }
  if (!/\.(md|markdown|pdf|png|jpe?g|gif|webp|svg|bmp)$/i.test(path)) throw new Error("nodeRecord.unsafeLink");
  const { openDocumentFile } = await import("./DocumentTab");
  const page = /^page=(\d+)$/i.exec(fragment ?? "");
  await openDocumentFile(
    path,
    /\.pdf$/i.test(path) ? { pdf: { page: page ? Math.max(1, Number(page[1])) : 1 } } : { heading: fragment },
  );
}

/** 这一条关联到了哪些卡片或分组框。board 是白板相对项目文件夹的路径，card 是编号 */
export function linkedCards(
  record: Pick<NodeRecord, "path">,
  item: Pick<RecordItem, "links">,
): { board: string; card: string }[] {
  const cards: { board: string; card: string }[] = [];
  for (const link of item.links) {
    const resolved = resolveRecordLinkPath(record.path, link.href);
    const card = /^node=(.+)$/.exec(resolved?.fragment ?? "")?.[1];
    if (resolved && card && /\.prg$/i.test(resolved.path)) cards.push({ board: resolved.path, card });
  }
  return cards;
}

/** 两个相对路径是不是同一块白板。Windows 和 macOS 的文件名默认不分大小写，斜杠方向也可能不同 */
export function sameBoard(a: string, b: string): boolean {
  const key = (path: string) => path.replace(/\\/g, "/").normalize("NFC").toLowerCase();
  return key(a) === key(b);
}

/**
 * 清单按条件只留一部分时，这一条留不留。tag：带这个标签的；
 * scope：关联到这块白板（相对项目文件夹的路径）上这几张卡片里任何一张的。两样都给就要都满足
 */
export function matchesRecordFilter(
  record: Pick<NodeRecord, "path">,
  item: Pick<RecordItem, "links" | "tags">,
  filter: { tag?: string | null; scope?: { board: string; cards: readonly string[] } },
): boolean {
  if (filter.tag && !item.tags.includes(filter.tag)) return false;
  const scope = filter.scope;
  return (
    !scope ||
    linkedCards(record, item).some(({ board, card }) => sameBoard(board, scope.board) && scope.cards.includes(card))
  );
}

/** 卡片或分组框上的字：第一行，太长就截断；上面没有字给空的 */
export function cardLabel(entity: unknown): string {
  const words =
    entity && typeof entity === "object" && "text" in entity && typeof entity.text === "string"
      ? entity.text.trim().split("\n")[0]
      : "";
  return words.length > 30 ? `${words.slice(0, 30)}…` : words;
}

/** 给项目里的一个文件（可以带卡片、页码、标题）做一条链接；文件不在项目里给 undefined */
export async function linkToTarget(
  root: string,
  record: NodeRecord,
  target: { path: string; fragment?: string; label: string },
): Promise<RecordLink | undefined> {
  const { ResearchFolder } = await import("./ResearchFolder");
  if (!ResearchFolder.isInside(target.path, root)) return undefined;
  const directory = ResearchFolder.toAbsolute(record.path.split("/").slice(0, -1).join("/"), root);
  const href =
    ResearchFolder.toRelative(target.path, directory).split("/").map(encodeURIComponent).join("/") +
    (target.fragment ? `#${encodeURIComponent(target.fragment)}` : "");
  const link = { label: target.label, href };
  await resolveRecordLink(root, record, link);
  return link;
}

export async function currentContextLink(root: string, record: NodeRecord): Promise<RecordLink | undefined> {
  const [{ store, activeResourceTabAtom }, { DocumentTab }, { Project }, { parseOutline }] = await Promise.all([
    import("@/state"),
    import("./DocumentTab"),
    import("@/core/Project"),
    import("./NoteHeadings"),
  ]);
  const active = store.get(activeResourceTabAtom);
  let path: string;
  let fragment = "";
  let label: string;
  if (active instanceof DocumentTab) {
    path = active.path;
    label = active.title;
    if (active.kind === "pdf") {
      fragment = `page=${active.pdfLocation.page}`;
      label += ` · p.${active.pdfLocation.page}`;
    } else if (active.markdown && active.outlinePosition) {
      const outline = parseOutline(active.markdown.text);
      const position = active.outlinePosition;
      const heading =
        "index" in position ? outline[position.index] : outline.filter((item) => item.line <= position.line).at(-1);
      if (heading) {
        fragment = heading.text;
        label += ` · ${heading.text}`;
      }
    }
  } else if (active instanceof Project && active.uri.scheme === "file") {
    path = active.uri.fsPath;
    label = active.title;
    const selected = active.stageManager.getSelectedEntities()[0];
    if (selected) {
      fragment = `node=${selected.uuid}`;
      // 选中了卡片：链接叫卡片上的字，比叫白板的文件名看得懂
      label = cardLabel(selected) || label;
    }
  } else return undefined;
  return linkToTarget(root, record, { path, fragment, label });
}
