// Builds the Unifolio Map — an Obsidian Canvas laid out like a Figma board:
// category frames, one card per branch, a roadmap lane, and an idea parking lot.

import {
  BRANCHES,
  CATEGORIES,
  BranchCategory,
  branchById,
  branchesByCategory,
} from "./model";
import type { UnifolioSettings } from "./settings";
import { branchNotePath, ideasInboxPath } from "./scaffold";

interface CanvasNode {
  id: string;
  type: "text" | "file" | "group";
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  text?: string;
  file?: string;
  label?: string;
}

interface CanvasEdge {
  id: string;
  fromNode: string;
  fromSide: "top" | "right" | "bottom" | "left";
  toNode: string;
  toSide: "top" | "right" | "bottom" | "left";
  color?: string;
}

const CARD_W = 300;
const CARD_H = 156;
const GAP_Y = 36;
const PAD_X = 36;
const PAD_TOP = 84;
const PAD_BOTTOM = 36;
const FRAME_W = CARD_W + PAD_X * 2;
const GAP_X = 96;
const ORDER: BranchCategory[] = ["product", "platform", "growth"];

function genId(): string {
  let s = "";
  for (let i = 0; i < 16; i++) {
    s += "0123456789abcdef"[Math.floor(Math.random() * 16)];
  }
  return s;
}

function frameHeight(branchCount: number): number {
  return PAD_TOP + branchCount * CARD_H + Math.max(0, branchCount - 1) * GAP_Y + PAD_BOTTOM;
}

export function buildCanvas(settings: UnifolioSettings): string {
  const root = settings.rootFolder;
  const nodes: CanvasNode[] = [];
  const edges: CanvasEdge[] = [];
  const cardOf = new Map<string, string>();
  const frameOf = new Map<BranchCategory, string>();

  const totalW = ORDER.length * FRAME_W + (ORDER.length - 1) * GAP_X;
  let tallestFrame = 0;

  // Category frames + one file card per branch.
  ORDER.forEach((cat, ci) => {
    const branches = branchesByCategory(cat);
    const h = frameHeight(branches.length);
    tallestFrame = Math.max(tallestFrame, h);
    const fx = ci * (FRAME_W + GAP_X);

    const frameId = genId();
    frameOf.set(cat, frameId);
    nodes.push({
      id: frameId,
      type: "group",
      x: fx,
      y: 0,
      width: FRAME_W,
      height: h,
      label: CATEGORIES[cat].label,
      color: CATEGORIES[cat].color,
    });

    branches.forEach((b, bi) => {
      const id = genId();
      cardOf.set(b.id, id);
      nodes.push({
        id,
        type: "file",
        file: branchNotePath(root, b),
        x: fx + PAD_X,
        y: PAD_TOP + bi * (CARD_H + GAP_Y),
        width: CARD_W,
        height: CARD_H,
        color: CATEGORIES[cat].color,
      });
    });
  });

  // Hub.
  const HUB_W = 380;
  const HUB_H = 150;
  const hubId = genId();
  nodes.push({
    id: hubId,
    type: "text",
    x: (totalW - HUB_W) / 2,
    y: -(HUB_H + 90),
    width: HUB_W,
    height: HUB_H,
    color: "3",
    text: "# 🧭 Unifolio\n\nThe whole company on one canvas.\n\n`unifolio.ca` · `unifolio.pro`",
  });
  ORDER.forEach((cat) => {
    edges.push({
      id: genId(),
      fromNode: hubId,
      fromSide: "bottom",
      toNode: frameOf.get(cat) as string,
      toSide: "top",
    });
  });

  // Dependency edges between branch cards.
  const colOf = (branchId: string): number => {
    const b = branchById(branchId);
    return b ? ORDER.indexOf(b.category) : 0;
  };
  BRANCHES.forEach((b) => {
    const toId = cardOf.get(b.id);
    if (!toId) return;
    b.dependsOn.forEach((depId) => {
      const fromId = cardOf.get(depId);
      if (!fromId) return;
      const fromCol = colOf(depId);
      const toCol = colOf(b.id);
      let fromSide: CanvasEdge["fromSide"] = "bottom";
      let toSide: CanvasEdge["toSide"] = "top";
      if (fromCol < toCol) {
        fromSide = "right";
        toSide = "left";
      } else if (fromCol > toCol) {
        fromSide = "left";
        toSide = "right";
      }
      edges.push({ id: genId(), fromNode: fromId, fromSide, toNode: toId, toSide, color: "4" });
    });
  });

  // Roadmap lane.
  const roadmapY = tallestFrame + 140;
  const ROAD_H = 470;
  nodes.push({
    id: genId(),
    type: "group",
    x: 0,
    y: roadmapY,
    width: totalW,
    height: ROAD_H,
    label: "🗺️ Roadmap",
  });

  const colGap = 30;
  const colW = (totalW - PAD_X * 2 - colGap * 2) / 3;
  const colY = roadmapY + PAD_TOP;
  const colH = ROAD_H - PAD_TOP - PAD_BOTTOM;

  const building = BRANCHES.filter((b) => b.status === "building")
    .map((b) => `${b.icon} ${b.name}`)
    .join("\n");
  const roadmapCols: { color?: string; text: string }[] = [
    {
      color: "4",
      text: `## ▶️ Now\n\n_Building right now_\n\n${building || "_nothing in flight_"}`,
    },
    {
      color: "3",
      text: "## ⏭️ Next\n\n_Queued up_\n\nPull the strongest ideas from the Parking Lot below as capacity frees up.",
    },
    {
      text: "## 🌙 Later\n\n_Someday / maybe_\n\nBigger bets that aren't scheduled yet — revisit each planning cycle.",
    },
  ];
  roadmapCols.forEach((c, i) => {
    nodes.push({
      id: genId(),
      type: "text",
      x: PAD_X + i * (colW + colGap),
      y: colY,
      width: colW,
      height: colH,
      color: c.color,
      text: c.text,
    });
  });

  // Ideas parking lot.
  const ideasY = roadmapY + ROAD_H + 140;
  const IDEAS_H = 430;
  nodes.push({
    id: genId(),
    type: "group",
    x: 0,
    y: ideasY,
    width: totalW,
    height: IDEAS_H,
    label: "💡 Ideas Parking Lot",
    color: "2",
  });

  const innerH = IDEAS_H - PAD_TOP - PAD_BOTTOM;
  const inboxW = 600;
  nodes.push({
    id: genId(),
    type: "file",
    file: ideasInboxPath(root),
    x: PAD_X,
    y: ideasY + PAD_TOP,
    width: inboxW,
    height: innerH,
    color: "2",
  });

  const rightX = PAD_X + inboxW + 36;
  const rightW = totalW - rightX - PAD_X;
  nodes.push({
    id: genId(),
    type: "text",
    x: rightX,
    y: ideasY + PAD_TOP,
    width: rightW,
    height: 150,
    text: "## 💡 Capture an idea\n\nCommand palette → **Unifolio: New idea**\n\nEvery idea is tagged and linked back to a branch.",
  });
  nodes.push({
    id: genId(),
    type: "text",
    x: rightX,
    y: ideasY + PAD_TOP + 170,
    width: rightW,
    height: innerH - 170,
    text:
      "### Legend\n\n🟦 Product · 🟩 Platform · 🟪 Growth\n\n🟢 Live · 🟡 Building · ⚪ Planned\n\nArrows show data & dependency flow. Double-click any card to open its note.",
  });

  return JSON.stringify({ nodes, edges }, null, 2);
}
