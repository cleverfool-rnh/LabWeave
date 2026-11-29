/**
 * 白板右键菜单里直接来自快捷键命令的项，按菜单里的一段一段列出来（值是快捷键命令的 id）。
 * 菜单只有这一份、顺序固定，不能自定义；每一项只在它自己的出现条件成立时才显示，
 * 所以选中文字时看不到连线的项，一段里一项都不出现时整段连同分隔线都不画。
 * 名字在文案文件的 `contextMenu.command` 里，不用快捷键设置页里那套长说明。
 * 不来自快捷键命令的项（字号、颜色、标记、移出分组等）写在 `components/context-menu-content.tsx` 里。
 */
export const BOARD_MENU = {
  create: ["createTextNodeFromMouseLocation", "createConnectPointFromMouseLocation"],
  history: ["undo", "redo"],

  textBorder: ["setTextNodeBorderSolid", "setTextNodeBorderDashed", "setTextNodeBorderNone"],
  section: ["folderSection", "toggleSectionLock"],
  sectionBorder: ["setSectionBorderSolid", "setSectionBorderDashed", "setSectionBorderNone"],
  link: ["editUrlNodeLink", "refreshReferenceBlockNode", "goToReferenceBlockSource"],

  edgeLine: ["setSelectedEdgesToSolid", "setSelectedEdgesToDashed", "setSelectedEdgesToDouble"],
  edgeArrow: [
    "setSelectedEdgesArrowDefault",
    "setSelectedEdgesArrowHollowTriangle",
    "setSelectedEdgesArrowFilledTriangle",
    "setSelectedEdgesArrowHollowDiamond",
    "setSelectedEdgesArrowFilledDiamond",
  ],
  edgeSource: [
    "setSelectedEdgeSourceConnectLocationUp",
    "setSelectedEdgeSourceConnectLocationDown",
    "setSelectedEdgeSourceConnectLocationLeft",
    "setSelectedEdgeSourceConnectLocationRight",
    "setSelectedEdgeSourceConnectLocationCenter",
  ],
  edgeTarget: [
    "setSelectedEdgeTargetConnectLocationUp",
    "setSelectedEdgeTargetConnectLocationDown",
    "setSelectedEdgeTargetConnectLocationLeft",
    "setSelectedEdgeTargetConnectLocationRight",
    "setSelectedEdgeTargetConnectLocationCenter",
  ],
  edge: ["straightenSelectedEdges", "switchEdgeToUndirectedEdge", "switchEdgeToArcEdge"],
  undirectedArrow: ["setMTUEdgeArrowOuter", "setMTUEdgeArrowInner", "setMTUEdgeArrowNone"],
  undirected: ["switchMTUEdgeRenderType", "resetMTUEdgeEndpointLocations", "switchUndirectedEdgeToEdge"],

  align: ["alignLeft", "alignCenterVertical", "alignRight", "alignTop", "alignCenterHorizontal", "alignBottom"],
  distribute: ["alignHorizontalSpaceBetween", "alignVerticalSpaceBetween"],
  pack: [
    "alignLeftToRightNoSpace",
    "alignTopToBottomNoSpace",
    "layoutToSquare",
    "layoutToTightSquare",
    "layoutToTightSquareDeep",
  ],
  width: ["adjustSelectedTextNodeWidthMin", "adjustSelectedTextNodeWidthAverage", "adjustSelectedTextNodeWidthMax"],
  layout: ["treeGraphAdjust", "treeReverseX", "treeReverseY", "dagGraphAdjust"],
  connect: ["connectTopToBottom", "connectLeftToRight", "connectAllSelectedEntities"],
  connectMore: ["createUndirectedEdgeFromEntities", "createMTUEdgeConvex", "graftNodeToTree", "removeNodeFromTree"],

  colorAdjust: [
    "increaseBrightness",
    "decreaseBrightness",
    "changeColorHueUp",
    "changeColorHueDown",
    "changeColorHueMajorUp",
    "changeColorHueMajorDown",
  ],

  moreText: [
    "mergeTextNodes",
    "splitTextNodes",
    "swapTextAndDetails",
    "removeFirstCharFromSelectedTextNodes",
    "removeLastCharFromSelectedTextNodes",
    "toggleCheckmarkOnTextNodes",
    "createTwinTextNode",
    "openTextNodeByContentExternal",
  ],
  moreConvert: [
    "textNodeToSection",
    "textNodeTreeToSection",
    "textNodeTreeToSectionNoDeep",
    "changeTextNodeToReferenceBlock",
  ],
  moreImage: [
    "setSelectedImageAsBackground",
    "unsetSelectedImageAsBackground",
    "compressImage",
    "swapSelectedImageRedBlueChannels",
    "saveSelectedImagesToProjectDirectory",
  ],
} as const satisfies Record<string, readonly string[]>;

/** 菜单里单独摆放、不在上面清单里的快捷键命令 */
export const BOARD_MENU_SINGLE_COMMANDS = [
  "cut",
  "copy",
  "paste",
  "deleteSelectedStageObjects",
  "selectAll",
  "changeTagBySelected",
  "packEntityToSection",
] as const;

export const BOARD_MENU_COMMAND_IDS: readonly string[] = [
  ...BOARD_MENU_SINGLE_COMMANDS,
  ...Object.values(BOARD_MENU).flat(),
];
