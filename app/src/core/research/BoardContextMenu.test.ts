import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { parse } from "yaml";

const platform = vi.hoisted(() => ({ mac: true }));
vi.mock("@/utils/platform", () => ({
  get isMac() {
    return platform.mac;
  },
  get isWindows() {
    return !platform.mac;
  },
  isLinux: false,
}));

import { formatMenuShortcut } from "@/utils/keyDisplay";
import { BOARD_MENU, BOARD_MENU_COMMAND_IDS } from "./BoardContextMenu";

describe("board context menu", () => {
  it("lists each command once, and every one is a registered key bind with a short name in both languages", () => {
    expect(new Set(BOARD_MENU_COMMAND_IDS).size).toBe(BOARD_MENU_COMMAND_IDS.length);
    const registered = readFileSync(
      "app/src/core/service/controlService/shortcutKeysEngine/shortcutKeysRegister.tsx",
      "utf8",
    );
    for (const locale of ["zh_CN", "en"]) {
      const names = parse(readFileSync(`app/src/locales/${locale}.yml`, "utf8")).contextMenu.command;
      // 文案里多出来的名字说明菜单删了项但文案没删
      expect(Object.keys(names).sort()).toEqual([...BOARD_MENU_COMMAND_IDS].sort());
    }
    for (const id of BOARD_MENU_COMMAND_IDS) {
      expect(registered, id).toContain(`id: "${id}"`);
    }
  });

  it("keeps the commands that only make sense together in the same group", () => {
    expect(BOARD_MENU.align).toHaveLength(6);
    expect(BOARD_MENU.edgeSource.map((id) => id.replace("Source", "Target"))).toEqual(BOARD_MENU.edgeTarget);
  });
});

describe("menu shortcut text", () => {
  it("writes shortcuts the way the system does and leaves out multi-press sequences", () => {
    platform.mac = true;
    expect(formatMenuShortcut("M-x")).toBe("⌘X");
    expect(formatMenuShortcut("S-M-z")).toBe("⇧⌘Z");
    expect(formatMenuShortcut("backspace")).toBe("⌫");
    expect(formatMenuShortcut("S-insert")).toBe("⇧Insert");
    expect(formatMenuShortcut("t t t")).toBeUndefined();
    expect(formatMenuShortcut("")).toBeUndefined();
    platform.mac = false;
    expect(formatMenuShortcut("C-x")).toBe("Ctrl+X");
    expect(formatMenuShortcut("C-S-g")).toBe("Ctrl+Shift+G");
    expect(formatMenuShortcut("delete")).toBe("Del");
  });
});
