import { describe, expect, it, vi } from "vitest";

vi.mock("@/core/stage/stageObject/abstract/Association", () => ({
  ConnectableAssociation: class {
    labelFontSize?: number;
    constructor(
      public text: string,
      private base = 32,
    ) {}
    get textFontSize() {
      return this.labelFontSize ?? this.base;
    }
  },
}));
vi.mock("@/core/stage/stageObject/entity/TextNode", () => ({
  TextNode: { FONT_SIZES: [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 64, 72, 96, 128, 192, 256] },
}));

import type { Project } from "@/core/Project";
import { ConnectableAssociation } from "@/core/stage/stageObject/abstract/Association";
import {
  edgeLabelFontSize,
  selectedLabeledEdges,
  setSelectedEdgeLabelFontSize,
  stepSelectedEdgeLabelFontSize,
} from "./EdgeLabelFontSize";

const Edge = ConnectableAssociation as unknown as new (text: string, base?: number) => ConnectableAssociation;

function board(selected: unknown[]) {
  const recordStep = vi.fn();
  const project = {
    stageManager: { getSelectedStageObjects: () => selected },
    historyManager: { recordStep },
  } as unknown as Project;
  return { project, recordStep };
}

describe("edge label font size in the context menu", () => {
  it("only counts selected edges that have a label", () => {
    const labeled = new Edge("因果");
    const { project } = board([labeled, new Edge("   "), { text: "一个节点" }]);
    expect(selectedLabeledEdges(project)).toEqual([labeled]);
  });

  it("shows the size the label is drawn at, rounded, until one is set", () => {
    const edge = new Edge("因果", 37.5);
    expect(edgeLabelFontSize(edge)).toBe(38);
    edge.labelFontSize = 20;
    expect(edgeLabelFontSize(edge)).toBe(20);
  });

  it("steps through the same sizes as text nodes, leaves edges already at the end alone", () => {
    const middle = new Edge("a", 37.5);
    const largest = new Edge("b", 256);
    const { project, recordStep } = board([middle, largest]);

    stepSelectedEdgeLabelFontSize(project, "increase");
    expect([middle.labelFontSize, largest.labelFontSize]).toEqual([48, undefined]);
    expect(recordStep).toHaveBeenCalledTimes(1);

    stepSelectedEdgeLabelFontSize(project, "decrease");
    expect([middle.labelFontSize, largest.labelFontSize]).toEqual([36, 192]);

    const smallest = new Edge("c", 8);
    const only = board([smallest]);
    stepSelectedEdgeLabelFontSize(only.project, "decrease");
    expect(smallest.labelFontSize).toBeUndefined();
    expect(only.recordStep).not.toHaveBeenCalled();
  });

  it("sets a typed size on every labeled edge with one undo step, and records nothing when it is already that size", () => {
    const first = new Edge("a");
    const second = new Edge("b", 20);
    const { project, recordStep } = board([first, second]);

    setSelectedEdgeLabelFontSize(project, 18);
    expect([first.labelFontSize, second.labelFontSize]).toEqual([18, 18]);
    expect(recordStep).toHaveBeenCalledTimes(1);

    setSelectedEdgeLabelFontSize(project, 18);
    expect(recordStep).toHaveBeenCalledTimes(1);
  });
});
