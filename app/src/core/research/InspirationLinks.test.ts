import { describe, expect, it } from "vitest";
import {
  describeLink,
  describeSource,
  findUrls,
  formatVideoTime,
  parseVideoTime,
  parseWebUrl,
  siteKey,
  urlAtTime,
} from "./InspirationLinks";

const t = (key: string, options?: Record<string, unknown>) =>
  options?.n === undefined ? key : `${key} ${String(options.n)}`;

describe("recognising a link without going online", () => {
  it.each([
    ["https://www.bilibili.com/video/BV1xx411c7mD/?t=754", "bilibili", "BV1xx411c7mD", 754, true],
    ["https://b23.tv/abc123", "bilibiliShort", "", undefined, true],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m23s", "youtube", "dQw4w9WgXcQ", 83, true],
    ["https://youtu.be/dQw4w9WgXcQ?start=90", "youtube", "dQw4w9WgXcQ", 90, true],
    ["https://vimeo.com/123456#t=45s", "vimeo", "vimeo.com/123456", 45, true],
    ["https://www.douyin.com/video/7300000000000000000", "douyin", "douyin.com/video/…", undefined, true],
    ["https://www.reddit.com/r/MachineLearning/comments/abc/x", "reddit", "r/MachineLearning", undefined, false],
    ["https://x.com/karpathy/status/1", "x", "@karpathy", undefined, false],
    ["https://mp.weixin.qq.com/s/abcdef", "wechat", "", undefined, false],
    ["https://example.com/blog/2026/post", "web", "example.com/blog/…", undefined, false],
  ])("%s", (url, site, detail, time, video) => {
    const info = describeLink(url)!;
    expect(info.site).toBe(site);
    expect(info.detail).toBe(detail);
    expect(info.time).toBe(time);
    expect(info.video).toBe(video);
  });

  it("tells Zhihu questions, answers and articles, and GitHub issues and discussions apart", () => {
    expect(siteKey(describeLink("https://www.zhihu.com/question/123")!)).toBe("zhihu_question");
    expect(siteKey(describeLink("https://www.zhihu.com/question/123/answer/456")!)).toBe("zhihu_answer");
    expect(siteKey(describeLink("https://zhuanlan.zhihu.com/p/789")!)).toBe("zhihu_article");
    const issue = describeLink("https://github.com/Dao-AILab/flash-attention/issues/1234")!;
    expect([siteKey(issue), issue.detail]).toEqual(["github_issue", "Dao-AILab/flash-attention#1234"]);
    expect(siteKey(describeLink("https://github.com/a/b/discussions/5")!)).toBe("github_discussion");
    expect(siteKey(describeLink("https://github.com/a/b")!)).toBe("github");
  });

  it("marks arXiv and DOI links as papers that can go into the library", () => {
    const arxiv = describeLink("https://arxiv.org/pdf/2104.09864v4.pdf")!;
    expect([arxiv.site, arxiv.detail, arxiv.paper]).toEqual(["arxiv", "2104.09864", true]);
    const doi = describeLink("https://doi.org/10.18653/v1/N18-2074")!;
    expect([doi.site, doi.detail, doi.paper]).toEqual(["doi", "10.18653/v1/N18-2074", true]);
    expect(describeLink("https://openreview.net/forum?id=abc")!.paper).toBe(false);
  });

  it("shows a DOI with a broken % escape as written instead of throwing", () => {
    expect(describeLink("https://doi.org/10.1234/abc%zz")!.detail).toBe("10.1234/abc%zz");
    expect(describeLink("https://doi.org/10.1000/100%")!.detail).toBe("10.1000/100%");
    expect(describeLink("https://doi.org/10.1000/a%2Fb")!.detail).toBe("10.1000/a/b");
  });

  it("only accepts http and https", () => {
    for (const text of ["file:///C:/secret.txt", "javascript:alert(1)", "ftp://example.com", "not a link"]) {
      expect(parseWebUrl(text)).toBeUndefined();
      expect(describeLink(text)).toBeUndefined();
    }
  });
});

describe("video timestamps", () => {
  it("reads the usual ways of writing a time", () => {
    expect(parseVideoTime("83")).toBe(83);
    expect(parseVideoTime("83s")).toBe(83);
    expect(parseVideoTime("83.6")).toBe(83);
    expect(parseVideoTime("1:23")).toBe(83);
    expect(parseVideoTime("1:02:03")).toBe(3723);
    expect(parseVideoTime("1m23s")).toBe(83);
    expect(parseVideoTime("1h2m3s")).toBe(3723);
    for (const bad of ["", "1:75", "abc", "1:2:3:4"]) expect(parseVideoTime(bad)).toBeUndefined();
  });

  it("writes a time as m:ss or h:mm:ss", () => {
    expect(formatVideoTime(83)).toBe("1:23");
    expect(formatVideoTime(5)).toBe("0:05");
    expect(formatVideoTime(3723)).toBe("1:02:03");
  });

  it("puts the time back into the link the way each site expects", () => {
    expect(urlAtTime("https://www.bilibili.com/video/BV1xx411c7mD", 754)).toBe(
      "https://www.bilibili.com/video/BV1xx411c7mD?t=754",
    );
    expect(urlAtTime("https://www.youtube.com/watch?v=abc&start=10", 83)).toBe(
      "https://www.youtube.com/watch?v=abc&t=83s",
    );
    expect(urlAtTime("https://vimeo.com/123", 45)).toBe("https://vimeo.com/123#t=45s");
    expect(urlAtTime("https://example.com/a", 45)).toBe("https://example.com/a");
    expect(urlAtTime("https://www.bilibili.com/video/BV1xx411c7mD", undefined)).toBe(
      "https://www.bilibili.com/video/BV1xx411c7mD",
    );
  });
});

describe("links typed into the text", () => {
  it("finds them and leaves sentence punctuation outside", () => {
    expect(
      findUrls("看这个 https://example.com/a?b=1。还有（https://zhihu.com/question/1）").map((found) => found.url),
    ).toEqual(["https://example.com/a?b=1", "https://zhihu.com/question/1"]);
    expect(findUrls("see https://en.wikipedia.org/wiki/Foo_(bar), ok").map((found) => found.url)).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
    ]);
  });
});

describe("how a source reads on a card", () => {
  it("shows the site and video id, the time, and where to open it", () => {
    expect(
      describeSource({ kind: "video", ref: "https://www.bilibili.com/video/BV1xx411c7mD", title: "", time: 754 }, t),
    ).toEqual({
      name: "sites.bilibili",
      detail: "BV1xx411c7mD",
      time: "12:34",
      href: "https://www.bilibili.com/video/BV1xx411c7mD?t=754",
      paper: false,
    });
  });

  it("puts a page title from a dragged link first, with the site after it", () => {
    const summary = describeSource(
      { kind: "web", ref: "https://www.zhihu.com/question/1/answer/2", title: "RoPE 外推" },
      t,
    );
    expect([summary.name, summary.detail]).toEqual(["RoPE 外推", "sites.zhihu_answer"]);
  });

  it("shows file name and page for papers and notes, and the written line for other sources", () => {
    expect(describeSource({ kind: "pdf", ref: "论文/shaw.pdf", title: "Shaw 2018", page: 3 }, t)).toMatchObject({
      name: "Shaw 2018",
      time: "page 3",
    });
    expect(describeSource({ kind: "other", ref: "", title: "组会 · 王老师提的" }, t)).toMatchObject({
      name: "sourceKinds.other",
      detail: "组会 · 王老师提的",
    });
  });
});
