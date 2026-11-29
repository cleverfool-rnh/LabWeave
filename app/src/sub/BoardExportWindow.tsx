import { Button } from "@/components/ui/button";
import { Project } from "@/core/Project";
import { boardImageSize, renderBoardImage } from "@/core/research/BoardSnapshot";
import { CopyEngineUtils } from "@/core/service/dataManageService/copyEngine/copyEngineUtils";
import { createSubWindow } from "@/core/subWindowOpen";
import { TabWorkspace } from "@/core/TabWorkspace";
import { activeResourceTabAtom } from "@/state";
import { Vector } from "@graphif/data-structures";
import { Rectangle } from "@graphif/shapes";
import { save } from "@tauri-apps/plugin-dialog";
import { writeFile } from "@tauri-apps/plugin-fs";
import i18next from "i18next";
import { useAtom } from "jotai";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

type Scope = "all" | "selected";

/** 一个白板单位画成几个像素 */
const SCALES = [1, 2, 3] as const;
/** 导出时最长边的上限；再大，有的机器建不出这么大的画布 */
const MAX_SIDE = 8192;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-3">
      <span className="text-muted-foreground w-16 shrink-0 text-sm">{label}</span>
      {children}
    </div>
  );
}

/** 几个选项里挑一个，当前的那个按下去 */
function Choice<T extends string | number | boolean>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="bg-muted flex gap-0.5 rounded-md p-0.5">
      {options.map((option) => (
        <Button
          key={String(option.value)}
          type="button"
          size="sm"
          variant={option.value === value ? "outline" : "ghost"}
          className="h-7 px-3"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

/** 把白板（整块或选中的部分）存成一张 PNG：选范围、清晰度、背景，下面写着图会有多大 */
export default function BoardExportWindow({ scope: initialScope, onDone }: { scope: Scope; onDone: () => void }) {
  const [tab] = useAtom(activeResourceTabAtom);
  const project = tab instanceof Project ? tab : undefined;
  const { t } = useTranslation("research", { keyPrefix: "exportImage" });
  const [scope, setScope] = useState<Scope>(initialScope);
  const [scale, setScale] = useState<number>(2);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, redraw] = useState(0);
  if (!project) return <></>;

  const selected = project.stageManager.getSelectedEntities();
  const selectedOnly = scope === "selected" && selected.length > 0;
  const options = {
    objects: selectedOnly ? CopyEngineUtils.getAllStageObjectFromEntities(project, selected) : undefined,
    pixelsPerUnit: scale,
    maxSide: MAX_SIDE,
    transparent,
  };
  const size = boardImageSize(project, options);

  const exportImage = async () => {
    setBusy(true);
    try {
      const name = project.title.replace(/\.[^.]+$/, "").replace(/[\\/:]/g, "-");
      const path = await save({
        title: t("title"),
        defaultPath: `${name}.png`,
        filters: [{ name: "PNG", extensions: ["png"] }],
      });
      if (!path) return;
      const blob = await renderBoardImage(project, options);
      if (!blob) return;
      await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
      toast.success(t("done", { name: path.split(/[\\/]/).pop() }));
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    // 窗口开着的时候用户可能回白板上改了选择；鼠标回到窗口里时重新算一遍
    <div className="flex flex-col gap-2 p-4" onPointerEnter={() => redraw((count) => count + 1)}>
      <Row label={t("scope")}>
        <Choice
          value={selectedOnly ? "selected" : "all"}
          onChange={setScope}
          options={[
            { value: "all", label: t("scopeAll") },
            { value: "selected", label: t("scopeSelected"), disabled: selected.length === 0 },
          ]}
        />
      </Row>
      <Row label={t("scale")}>
        <Choice value={scale} onChange={setScale} options={SCALES.map((value) => ({ value, label: `${value}×` }))} />
      </Row>
      <Row label={t("background")}>
        <Choice
          value={transparent}
          onChange={setTransparent}
          options={[
            { value: false, label: t("backgroundBoard") },
            { value: true, label: t("backgroundTransparent") },
          ]}
        />
      </Row>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-muted-foreground text-xs tabular-nums">
          {size
            ? t(size.shrunk ? "sizeShrunk" : "size", { width: size.width, height: size.height, max: MAX_SIDE })
            : t("empty")}
        </span>
        <Button type="button" size="sm" disabled={busy || !size} onClick={() => void exportImage()}>
          {t("export")}
        </Button>
      </div>
    </div>
  );
}

/** scope 不给时：选中了东西就默认导出选中的，否则整块 */
BoardExportWindow.open = (project: Project, scope?: Scope) => {
  const selectedSomething = project.stageManager.getSelectedEntities().length > 0;
  const win = createSubWindow("BoardExportWindow", {
    title: i18next.t("exportImage.title", { ns: "research" }),
    contextTarget: "activeResourceTab",
    children: (
      <BoardExportWindow
        scope={scope ?? (selectedSomething ? "selected" : "all")}
        onDone={() => void TabWorkspace.close(win.id)}
      />
    ),
    rect: new Rectangle(new Vector(160, 140), new Vector(420, 220)),
    closable: true,
    closeOnEscape: true,
  });
  return win;
};
