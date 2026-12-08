import { describe, expect, it, vi } from "vitest";

const saved = vi.hoisted(() => new Map<string, unknown>([["language", "id"]]));
vi.mock("@tauri-apps/plugin-store", () => ({
  LazyStore: class {
    async init() {}
    async entries() {
      return [...saved.entries()];
    }
    async set(key: string, value: unknown) {
      saved.set(key, structuredClone(value));
    }
    async save() {}
  },
}));
vi.mock("@/components/ui/dialog", () => ({ Dialog: { confirm: vi.fn() } }));
vi.mock("@/utils/platform", () => ({ isMac: false }));

describe("interface language setting", () => {
  it("moves the removed languages to their closest remaining one instead of reporting a broken setting", async () => {
    const { Settings, settingsSchema } = await import("@/core/service/Settings");
    expect(Settings.language).toBe("en");
    expect(settingsSchema.shape.language.parse("zh_TWC")).toBe("zh_TW");
    expect(settingsSchema.shape.language.parse(undefined)).toBe("zh_CN");
    expect(settingsSchema.shape.language.safeParse("fr").success).toBe(false);
  });
});
