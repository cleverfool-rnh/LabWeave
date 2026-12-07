import i18next from "i18next";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";

/*
 * 「任务」页签、记录面板、阶段总结都要用的几样小东西。单独放一个文件：
 * 页签那个文件要引白板和标签页的代码，记录面板只为了几句文案不该把它们都带进来。
 */

export type Translate = (key: string, options?: Record<string, unknown>) => string;

export function useRecordText(): Translate {
  const { t } = useTranslation("research");
  return useCallback(
    (key, options) => t(`nodeRecord.${key}`, { ...options, interpolation: { escapeValue: false } }),
    [t],
  );
}

/** 错误代码换成给人看的话：nodeRecord.xxx 有专门的文案，别的原样给 */
export function recordErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const key = /^nodeRecord\.(\w+)$/.exec(message)?.[1];
  return key && i18next.exists(`nodeRecord.errors.${key}`, { ns: "research" })
    ? i18next.t(`nodeRecord.errors.${key}`, { ns: "research" })
    : message;
}

export const projectName = (root: string) => root.replace(/\\/g, "/").split("/").filter(Boolean).at(-1) ?? root;
