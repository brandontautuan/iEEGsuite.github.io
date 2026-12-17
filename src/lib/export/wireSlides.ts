import type PptxGenJS from "pptxgenjs";
import { W, H } from "../cortex";
import { darkenHex, stripHash } from "../color";
import { wireCaption, type Wire, type WireExport, type WireImage } from "../depthWires";

const pageWidth = 13.33;
const ink = "182430", muted = "546976", accent = "2F6F6B";
type Slide = PptxGenJS.Slide;
type Box = { x: number; y: number; w: number; h: number };

function text(slide: Slide, value: string, box: Box, size: number, color = ink,
              align: "left" | "right" | "center" = "left", bold = false) {
  slide.addText(value, {
    ...box, margin: 0, fontSize: size, fontFace: "Arial", color, bold, align,
    valign: "middle", fit: "shrink", wrap: false,
  });
}

function rule(slide: Slide, y: number) {
  slide.addShape("line", { x: 0.48, y, w: pageWidth - 0.96, h: 0, line: { color: "DCE6E5", width: 0.75 } });
}

function addView(pptx: PptxGenJS, title: string, label: string, opacity: number, batch: string, caption: string) {
  const slide = pptx.addSlide();
  text(slide, title, { x: 0.5, y: 0.23, w: 4.5, h: 0.45 }, 23, accent, "left", true);
  text(slide, [label, batch].filter(Boolean).join("    "),
    { x: 5.1, y: 0.3, w: 7.73, h: 0.3 }, 12, muted, "right");
  rule(slide, 0.87);
  rule(slide, 6.92);
  text(slide, caption, { x: 0.5, y: 7.04, w: 5.0, h: 0.26 }, 11, muted);
  text(slide, `Brain opacity ${Math.round(opacity * 100)}%`, { x: 10, y: 7.04, w: 2.83, h: 0.26 }, 11, muted, "right");
  slide.addShape("ellipse", { x: 5.55, y: 7.115, w: 0.11, h: 0.11, fill: { color: accent }, line: { type: "none" } });
  text(slide, "Entry", { x: 5.74, y: 7.04, w: 0.75, h: 0.26 }, 11);
  text(slide, "×", { x: 6.72, y: 7.025, w: 0.22, h: 0.28 }, 17, accent, "center", true);
  text(slide, "Target", { x: 7.03, y: 7.04, w: 0.9, h: 0.26 }, 11);
  return slide;
}

function picture(slide: Slide, image: WireImage, center: number, width: number) {
  const h = width * H / W;
  const box = { x: center - width/2, y: 3.9 - h/2, w: width, h };
  slide.addImage({ data: image.data, ...box });
  return image.paths.map(w => ({
    ...w, entry: { ...w.entry, x: box.x + w.entry.x * width/W, y: box.y + w.entry.y * h/H },
  }));
}

// Reserve spaced slots outside the brain, then untangle the leaders.
function callouts(slide: Slide, paths: Wire[], left: boolean, innerEdge: number) {
  const list = paths.slice().sort((a, b) => a.entry.y - b.entry.y);
  const gap = 0.38;
  const x = left ? innerEdge : pageWidth - innerEdge;
  const labelWidth = Math.min(1.7, innerEdge - 0.22);
  let prev = 1.65 - gap;
  const slots = list.map((path, i) => {
    prev = Math.min(6.5 - (list.length - i - 1)*gap, Math.max(prev + gap, path.entry.y));
    return prev;
  });
  // Entry points have different X positions. Sorting only by Y can still
  // cross two leaders. Swapping a crossing pair always shortens their sum.
  const distance = (i: number, j: number) => Math.hypot(list[i].entry.x - x, list[i].entry.y - slots[j]);
  let improved;
  do {
    improved = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (distance(i,j) + distance(j,i) < distance(i,i) + distance(j,j) - 1e-8) {
          [list[i], list[j]] = [list[j], list[i]];
          improved = true;
        }
      }
    }
  } while (improved);
  list.forEach((path, i) => {
    const y = slots[i];
    const color = stripHash(darkenHex(path.color, 0.23));
    const dx = path.entry.x - x, dy = path.entry.y - y;
    const length = Math.hypot(dx, dy);
    if (length > 0.12) {
      const end = 1 - 0.11 / length;
      slide.addShape("line", {
        x: Math.min(x, x + dx*end), y: Math.min(y, y + dy*end),
        w: Math.abs(dx*end), h: Math.abs(dy*end), flipV: dx*dy < 0,
        line: { color, width: 0.8, transparency: 36 },
      });
    }
    text(slide, path.name, { x: left ? x - labelWidth - 0.08 : x + 0.08, y: y - 0.16, w: labelWidth, h: 0.32 },
      12, color, left ? "right" : "left", true);
  });
}

export function addWireSlides(pptx: PptxGenJS, source: WireExport, label: string, showNames: boolean) {
  const { paths, opacity } = source.view;
  const sides = [0, 1].map(side => paths.filter(p => p.side === side));
  const perSide = 13;
  const count = Math.ceil(Math.max(sides[0].length, sides[1].length) / perSide);
  for (let i = 0; i < count; i++) {
    const batch = count > 1 ? `Group ${i+1} of ${count}` : "";
    const group = sides.flatMap(s => s.slice(i*perSide, (i+1)*perSide));
    const images = source.images(group);
    const slide = (title: string) => addView(pptx, title, label, opacity, batch, wireCaption(group));
    const front = slide("Front view");
    const side = slide("Side views");
    const top = slide("Top view");
    const frontPaths = picture(front, images.front, pageWidth/2, 9.6);
    const topPaths = picture(top, images.top, pageWidth/2, 9.6);
    // Both side images are placed before drawing leaders or labels.
    const lateral = [picture(side, images.left, 3.56, 6.13), picture(side, images.right, pageWidth - 3.56, 6.13)];
    for (const hemisphere of [0, 1]) {
      const name = hemisphere ? "Right hemisphere" : "Left hemisphere";
      const header = (slide: Slide, center: number, y: number) =>
        text(slide, name, { x: center - 1.35, y, w: 2.7, h: 0.34 }, 13, muted, "center", true);
      header(front, hemisphere ? 2.04 : pageWidth-2.04, 1.08);
      header(side, hemisphere ? pageWidth-3.56 : 3.56, 1.45);
      header(top, hemisphere ? pageWidth-2.65 : 2.65, 1.08);
      if (showNames) {
        callouts(front, frontPaths.filter(p => p.side === hemisphere), hemisphere === 1, 3.22);
        callouts(side, lateral[hemisphere], hemisphere === 0, 1.08);
        callouts(top, topPaths.filter(p => p.side === hemisphere), hemisphere === 0, 4.06);
      }
    }
    text(top, "Anterior", { x: 5.8, y: 0.93, w: 1.73, h: 0.24 }, 10, muted, "center");
    text(top, "Posterior", { x: 5.8, y: 6.66, w: 1.73, h: 0.22 }, 10, muted, "center");
  }
}
