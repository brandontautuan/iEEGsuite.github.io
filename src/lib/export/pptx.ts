import PptxGenJS from "pptxgenjs";
import { addWireSlides } from "./wireSlides";
import { wireCaption, type WireExport } from "../depthWires";
import { depthMarks, referenceOpacity, type ProjectedElectrode } from "../useCortex";
import { depthLabels } from "../depthLabels";
import { cropHalf, fetchImageAsDataUrl, getImageSize, rasterizeSketches, type CapturedView } from "./capture";
import { REF_W } from "../constants";
import { FIGURES, canvasHeight } from "../figures";
import { darkenHex, stripHash } from "../color";
import { centroid } from "../geometry";
import { contactRadiusPx, gridContacts, gridCorners, gridSizePx, localToPixels } from "../grid";
import type { Electrode, FigureId, FreehandSketch, GridElectrode, Point, TextAnnotation } from "../../types";

interface PptxOptions {
  /** Which brain figure the plan is drawn on -- picks the background image and canvas aspect. */
  figure: FigureId;
  /** Standard 3D cameras and guides, without the editable annotations. */
  background?: string;
  currentView?: CapturedView;
  wireExport?: WireExport;
  electrodes: ProjectedElectrode[];
  sketches: FreehandSketch[];
  texts: TextAnnotation[];
  patientLabel: string;
  planNotes: string;
  institution?: string;
  showNames: boolean;
  filename: string;
}

const SLIDE_W = 13.33;
const SLIDE_H = 7.5;
const DIAGRAM_TOP = 1.3;
const DIAGRAM_MAX_W = 12.3;
const DIAGRAM_MAX_H = 6.0;
const DOT_R = 0.033; // inches
const LABEL_GAP = 0.02; // inches between a marker's edge and its name label
const X_R = 0.075; // Change this value to adjust the PowerPoint X-marker size (in inches).

type SlideRect = { x: number; y: number; w: number; h: number };

function fitRect(aspect: number): SlideRect {
  let w = DIAGRAM_MAX_W;
  let h = w / aspect;
  if (h > DIAGRAM_MAX_H) {
    h = DIAGRAM_MAX_H;
    w = h * aspect;
  }
  return { x: (SLIDE_W - w) / 2, y: DIAGRAM_TOP, w, h };
}

// Fits an image into `box`, preserving aspect ratio and maximizing height first
// (rather than width first, as fitRect() does) -- used for the overview slide so
// the figure uses the full available slide height whenever the aspect ratio allows,
// only shrinking to the box width if the image is too wide to fit at full height.
function fitRectToHeight(aspect: number, box: SlideRect): SlideRect {
  let h = box.h;
  let w = h * aspect;
  if (w > box.w) {
    w = box.w;
    h = w / aspect;
  }
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

export async function exportWorkspacePptx({
  figure,
  background,
  currentView,
  wireExport,
  electrodes,
  sketches,
  texts,
  patientLabel,
  planNotes,
  institution,
  showNames,
  filename,
}: PptxOptions) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "IEEGMAP_16x9", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "IEEGMAP_16x9";

  const base = (import.meta as unknown as { env: { BASE_URL: string } }).env.BASE_URL;
  // Canvas space (REF_W x REF_H) is what marker/label sizes and grid geometry are measured in.
  const REF_H = canvasHeight(figure);
  const bgFull = background ?? await fetchImageAsDataUrl(`${base}${FIGURES[figure].imageFile}`);
  const bgLeft = await cropHalf(bgFull, "left");
  const bgRight = await cropHalf(bgFull, "right");
  const fullSize = await getImageSize(bgFull);

  // Rasterized at the image's own pixel size so the sketch fills stay as sharp as the background.
  const sketchOverlayFull = rasterizeSketches(sketches, fullSize.width, fullSize.height);
  const sketchOverlayLeft = sketchOverlayFull ? await cropHalf(sketchOverlayFull, "left") : null;
  const sketchOverlayRight = sketchOverlayFull ? await cropHalf(sketchOverlayFull, "right") : null;

  const titleColor = "2F6F6B";
  const mutedColor = "647480";

  // Measure in points at the same font as the deck. Leave a little space for
  // differences between PowerPoint's text metrics and the browser's.
  const metrics = document.createElement("canvas").getContext("2d")!;
  function wrap(text: string, widthInches: number, size: number) {
    metrics.font = `${size}px Arial`;
    const fits = (s: string) => metrics.measureText(s).width <= widthInches * 72 * 0.94;
    return text.split(/\r\n?|\n/).flatMap(paragraph => {
      const lines = [""];
      const append = (word: string) => {
        const i = lines.length - 1;
        if (lines[i] && !fits(lines[i] + word)) lines.push(word);
        else lines[i] += word;
      };
      for (const word of paragraph.match(/\S+\s*|\s+/gu) ?? []) {
        if (fits(word)) append(word);
        else for (const ch of word) append(ch);
      }
      return lines.map(line => line.trimEnd());
    });
  }

  function rowHeight(e: Electrode, widths: number[], size: number) {
    const cells = [e.name, e.entryName || "--", e.targetName || "--"];
    const lines = Math.max(...cells.map((s, i) => wrap(s, widths[i+1] - 0.07, size).length));
    return 0.07 + lines * size * 1.25 / 72;
  }

  function addTitleSlide(title: string, viewLabel?: string) {
    const slide = pptx.addSlide();
    slide.addText(title, { x: 0.5, y: 0.3, fontSize: 22, bold: true, color: titleColor, fontFace: "Arial" });
    const caption = [patientLabel, institution, viewLabel, wireExport && wireCaption(wireExport.view.paths)].filter(Boolean);
    if (caption.length) {
      slide.addText(caption.join("   ·   "), {
        x: 0.5,
        y: 0.85,
        fontSize: 11,
        color: mutedColor,
        fontFace: "Arial",
      });
    }
    return slide;
  }

  const referenceFade = Math.round(100 * (1 - referenceOpacity));
  function addDot(slide: PptxGenJS.Slide, pt: { x: number; y: number }, colorHex: string, reference = false) {
    slide.addShape("ellipse", {
      x: pt.x - DOT_R,
      y: pt.y - DOT_R,
      w: DOT_R * 2,
      h: DOT_R * 2,
      fill: { color: stripHash(colorHex), transparency: reference ? referenceFade : 0 },
      line: { type: "none" },
    });
  }

  function addTargetX(slide: PptxGenJS.Slide, pt: { x: number; y: number }, colorHex: string, reference: boolean) {
    slide.addShape("mathMultiply", {
      x: pt.x - X_R,
      y: pt.y - X_R,
      w: X_R * 2,
      h: X_R * 2,
      fill: { color: stripHash(colorHex), transparency: reference ? referenceFade : 0 },
      line: figure === "3d" ? { color: "FFFFFF", width: 0.5 } : { type: "none" },
    });
  }

  /** Straight segment between two slide points; used for grid outlines and trajectories. */
  function addSegment(
    slide: PptxGenJS.Slide,
    a: { x: number; y: number },
    b: { x: number; y: number },
    colorHex: string,
    widthPt: number,
    dashed = false
  ) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.max(Math.abs(b.x - a.x), 0.005);
    const h = Math.max(Math.abs(b.y - a.y), 0.005);
    const topLeftToBottomRight = (a.x <= b.x) === (a.y <= b.y);
    slide.addShape("line", {
      x,
      y,
      w,
      h,
      line: dashed
        ? { color: stripHash(colorHex), width: widthPt, dashType: "dash" }
        : { color: stripHash(colorHex), width: widthPt },
      flipV: !topLeftToBottomRight,
    });
  }

  /**
   * Grid / strip array: outline plus one small circle per contact. `pxScale` converts
   * REF pixels to slide inches, so contacts keep their on-canvas size.
   */
  function addGridArray(
    slide: PptxGenJS.Slide,
    grid: GridElectrode,
    toSlide: (p: Point) => { x: number; y: number },
    pxScale: number,
    half?: "L" | "R"
  ) {
    const px = (p: { x: number; y: number }) => toSlide({ x: p.x / REF_W, y: p.y / REF_H });
    const seam = REF_W / 2;
    const inside = (p: Point) => !half || (p.x < seam ? "L" : "R") === half;
    const corners = gridCorners(grid, REF_H);
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      if (!inside(a) && !inside(b)) continue;
      // Clip each rotated edge at the crop seam without folding contacts onto it.
      const cut = () => ({ x: seam, y: a.y + (b.y - a.y) * (seam - a.x) / (b.x - a.x) });
      addSegment(slide, px(inside(a) ? a : cut()), px(inside(b) ? b : cut()), grid.color, 1.5);
    }
    const radius = contactRadiusPx(grid);
    const rIn = radius * pxScale;
    gridContacts(grid, REF_H).forEach((c) => {
      if (!inside(c)) return;
      const p = px(c);
      slide.addShape("ellipse", {
        x: p.x - rIn,
        y: p.y - rIn,
        w: rIn * 2,
        h: rIn * 2,
        fill: { color: "FFFFFF" },
        line: { color: stripHash(grid.color), width: 1 },
      });
      if (grid.contactNumbers && radius >= 7) {
        slide.addText(String(c.number), {
          x: p.x - rIn, y: p.y - rIn, w: rIn * 2, h: rIn * 2,
          fontSize: rIn * 72 * 1.05, color: stripHash(grid.color), fontFace: "Arial", bold: true,
          align: "center", valign: "middle", fit: "shrink", wrap: false, margin: 0,
        });
      }
    });
    if (showNames) {
      const { h } = gridSizePx(grid);
      const label = localToPixels(grid, 0, -h / 2 - 18, REF_H);
      if (inside(label)) addNameLabel(slide, px(label), grid.name, grid.color, false);
    }
  }

  /** Free-standing text labels, sized from their on-canvas font size. */
  function drawTexts(
    slide: PptxGenJS.Slide,
    list: TextAnnotation[],
    toSlide: (p: Point) => { x: number; y: number },
    pxScale: number
  ) {
    list.forEach((t) => {
      const p = toSlide(t.position);
      const fontSize = Math.max(6, t.fontSize * pxScale * 72);
      const lines = t.content.split("\n").length;
      const h = (fontSize / 72) * 1.35 * lines;
      slide.addText(t.content, {
        x: p.x - 2,
        y: p.y - h / 2,
        w: 4,
        h,
        align: "center",
        valign: "middle",
        fontSize,
        bold: t.bold,
        color: stripHash(t.color),
        fontFace: "Arial",
        margin: 0,
      });
    });
  }

  function addTrajectoryLine(slide: PptxGenJS.Slide, a: { x: number; y: number }, b: { x: number; y: number }, colorHex: string, opacity: number) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.max(Math.abs(b.x - a.x), 0.005);
    const h = Math.max(Math.abs(b.y - a.y), 0.005);
    const topLeftToBottomRight = (a.x <= b.x) === (a.y <= b.y);
    slide.addShape("line", {
      x,
      y,
      w,
      h,
      line: { color: stripHash(colorHex), width: 1.5, dashType: "dash", transparency: Math.round(100 * (1 - opacity)) },
      flipV: !topLeftToBottomRight,
    });
  }

  /** Name label just outside a marker of radius `r` (inches): text anchored to the side facing the marker. */
  function addNameLabel(
    slide: PptxGenJS.Slide,
    pt: { x: number; y: number },
    text: string,
    colorHex: string,
    below: boolean,
    r = 0
  ) {
    const h = 0.22;
    const off = r + LABEL_GAP;
    slide.addText(text, {
      x: pt.x - 0.5,
      y: below ? pt.y + off : pt.y - off - h,
      w: 1.0,
      h,
      align: "center",
      valign: below ? "top" : "bottom",
      fontSize: 8,
      bold: true,
      color: stripHash(colorHex),
      fontFace: "Courier New",
      wrap: false,
      fit: "shrink",
      margin: 0,
    });
  }

  function addSketchLabel(slide: PptxGenJS.Slide, pt: { x: number; y: number }, text: string, colorHex: string) {
    const h = 0.24;
    slide.addText(text, {
      x: pt.x - 0.6,
      y: pt.y - h / 2,
      w: 1.2,
      h,
      align: "center",
      fontSize: 9,
      bold: true,
      color: stripHash(colorHex),
      fontFace: "Arial",
      margin: 0,
    });
  }

  function drawElectrodes(
    slide: PptxGenJS.Slide,
    list: ProjectedElectrode[],
    toSlide: (p: Point) => { x: number; y: number },
    pxScale: number,
    half?: "L" | "R"
  ) {
    // Match each marker to the corresponding crop, even after a rename or
    // when a user has dragged the two endpoints onto different hemispheres.
    const includes = (p: Point) => !half || (p.x < 0.5 ? "L" : "R") === half;
    const font = 9;
    const labels = showNames && figure === "3d"
      ? depthLabels(list, font / (72 * pxScale), (X_R + LABEL_GAP) / pxScale) : undefined;
    list.forEach((e) => {
      if (e.type === "grid") {
        addGridArray(slide, e, toSlide, pxScale, half);
        return;
      }
      const { entries, targets, lines } = depthMarks(e, figure === "3d", !!wireExport);
      const nameAt = (point: Point, below: boolean, radius: number) => {
        const position = labels?.get(point);
        if (!position) return addNameLabel(slide, toSlide(point), e.name, e.color, below, radius);
        const color = darkenHex(e.color, 0.23);
        const { x, y } = toSlide(position.center);
        if (position.leader) addSegment(slide, toSlide(point), toSlide(position.leader), color, 0.55);
        const w = (e.name.length * 0.61 + 0.34) * font / 72, h = font * 1.24 / 72;
        slide.addText(e.name, {
          x: x - w / 2, y: y - h / 2, w, h, align: "center", valign: "middle", margin: 0,
          fontFace: "Courier New", fontSize: font, bold: true, color: stripHash(color), wrap: false,
        });
      };
      for (const { entry, target, opacity } of lines) {
        if (includes(entry) && includes(target)) addTrajectoryLine(slide, toSlide(entry), toSlide(target), e.color, opacity);
      }
      for (const { point, reference, label, below } of entries) {
        if (!includes(point)) continue;
        const pt = toSlide(point);
        addDot(slide, pt, e.color, reference);
        if (showNames && label) nameAt(point, below, DOT_R);
      }
      for (const { point, reference, label, below } of targets) {
        if (!includes(point)) continue;
        const pt = toSlide(point);
        addTargetX(slide, pt, e.color, reference);
        if (showNames && label) nameAt(point, below, X_R);
      }
    });
  }

  function drawSketchLabels(slide: PptxGenJS.Slide, list: FreehandSketch[], toSlide: (p: Point) => { x: number; y: number }) {
    list.forEach((sk) => {
      const c = centroid(sk.points);
      addSketchLabel(slide, toSlide(c), sk.label, sk.color);
    });
  }

  function addDiagramSlide(
    title: string,
    bgDataUrl: string,
    sketchOverlay: string | null,
    aspect: number,
    half: "L" | "R",
    sketchList: FreehandSketch[],
    textList: TextAnnotation[],
    localMap: (p: Point) => Point
  ) {
    const slide = addTitleSlide(title);
    const rect = fitRect(aspect);
    slide.addImage({ data: bgDataUrl, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    if (sketchOverlay) {
      slide.addImage({ data: sketchOverlay, x: rect.x, y: rect.y, w: rect.w, h: rect.h });
    }
    const toSlide = (p: Point) => {
      const local = localMap(p);
      return { x: rect.x + local.x * rect.w, y: rect.y + local.y * rect.h };
    };
    // Vertical scale is isotropic for both the full image and the cropped halves.
    const pxScale = rect.h / REF_H;
    drawSketchLabels(slide, sketchList, toSlide);
    drawElectrodes(slide, electrodes, toSlide, pxScale, half);
    drawTexts(slide, textList, toSlide, pxScale);
    return slide;
  }

  function sketchInHalf(sk: FreehandSketch, half: "L" | "R"): boolean {
    const c = centroid(sk.points);
    return half === "L" ? c.x < 0.5 : c.x >= 0.5;
  }

  // Put the requested camera first so opening the file shows the live view.
  if (currentView) {
    const slide = addTitleSlide("Current view", currentView.label);
    const { width, height } = await getImageSize(currentView.image);
    slide.addImage({ data: currentView.image, ...fitRect(width / height) });
  }

  // Standard overview with a compact electrode summary on the left.
  const overviewSlide = addTitleSlide("Both Hemispheres");
  const narrow = [0.34, 0.68, 1.35, 1.48];
  const compact = electrodes.length <= 16 &&
    electrodes.reduce((height, e) => height + rowHeight(e, narrow, 7.5), 0.23) <= 5.85;
  const diagramX = compact ? 4.65 : 0.5;
  const overviewBox: SlideRect = { x: diagramX, y: DIAGRAM_TOP, w: SLIDE_W - diagramX - 0.5, h: SLIDE_H - DIAGRAM_TOP - 0.35 };
  const overviewRect = fitRectToHeight(fullSize.width / fullSize.height, overviewBox);
  overviewSlide.addImage({
    data: bgFull,
    x: overviewRect.x,
    y: overviewRect.y,
    w: overviewRect.w,
    h: overviewRect.h,
  });
  if (sketchOverlayFull) {
    overviewSlide.addImage({
      data: sketchOverlayFull,
      x: overviewRect.x,
      y: overviewRect.y,
      w: overviewRect.w,
      h: overviewRect.h,
    });
  }
  const overviewToSlide = (p: Point) => ({
    x: overviewRect.x + p.x * overviewRect.w,
    y: overviewRect.y + p.y * overviewRect.h,
  });
  const overviewPxScale = overviewRect.h / REF_H;
  drawSketchLabels(overviewSlide, sketches, overviewToSlide);
  drawElectrodes(overviewSlide, electrodes, overviewToSlide, overviewPxScale);
  drawTexts(overviewSlide, texts, overviewToSlide, overviewPxScale);

  const sorted = [...electrodes].sort((a, b) => a.order - b.order);
  const summaryRows: PptxGenJS.TableRow[] = [
    [
      { text: "#", options: { bold: true, fill: { color: "DDE7EA" } } },
      { text: "Name", options: { bold: true, fill: { color: "DDE7EA" } } },
      { text: "Entry", options: { bold: true, fill: { color: "DDE7EA" } } },
      { text: "Target", options: { bold: true, fill: { color: "DDE7EA" } } },
    ],
    ...sorted.map((e, i) => {
      const fill = i % 2 === 0 ? "F7F9FA" : "EAF0F2";
      return [
        { text: String(i + 1), options: { fill: { color: fill } } },
        { text: e.name, options: { fill: { color: fill } } },
        { text: e.entryName || "--", options: { fill: { color: fill } } },
        { text: e.targetName || "--", options: { fill: { color: fill } } },
      ];
    }),
  ];
  const tableStyle: PptxGenJS.TableProps = {
    x: 0.45, y: 1.3, w: 3.85, fontSize: 7.5, fontFace: "Arial",
    border: { type: "solid", color: "D5DDE1", pt: 0.6 },
    margin: 0.035, colW: narrow, autoPage: false,
  };
  if (compact) overviewSlide.addTable(summaryRows, tableStyle);

  // Left hemisphere only
  addDiagramSlide(
    "Left Hemisphere",
    bgLeft,
    sketchOverlayLeft,
    fullSize.width / 2 / fullSize.height,
    "L",
    sketches.filter((sk) => sketchInHalf(sk, "L")),
    texts.filter((t) => t.position.x < 0.5),
    (p) => ({ x: Math.min(1, Math.max(0, p.x * 2)), y: p.y })
  );

  // Right hemisphere only
  addDiagramSlide(
    "Right Hemisphere",
    bgRight,
    sketchOverlayRight,
    fullSize.width / 2 / fullSize.height,
    "R",
    sketches.filter((sk) => sketchInHalf(sk, "R")),
    texts.filter((t) => t.position.x >= 0.5),
    (p) => ({ x: Math.min(1, Math.max(0, (p.x - 0.5) * 2)), y: p.y })
  );

  if (wireExport) addWireSlides(pptx, wireExport, patientLabel, showNames);

  // Page by wrapped height, including the header. A detailed description
  // can occupy several lines even when the plan has relatively few rows.
  if (!compact) {
    const wide = [0.6, 1.7, 5, 5];
    for (let i = 0; i < sorted.length;) {
      const heights = [0.265];
      let used = heights[0];
      let end = i;
      while (end < sorted.length && end < i + 20) {
        const h = Math.max(0.265, rowHeight(sorted[end], wide, 10.5));
        if (end > i && used + h > 5.85) break;
        heights.push(h);
        used += h;
        end++;
      }
      const rows = summaryRows.slice(i + 1, end + 1);
      const slide = addTitleSlide(`Electrodes ${i + 1}–${i + rows.length} of ${sorted.length}`);
      slide.addTable([summaryRows[0], ...rows], {
        ...tableStyle, w: 12.3, colW: wide, fontSize: 10.5, rowH: heights, valign: "middle",
      });
      i = end;
    }
  }

  const withNotes = sorted.filter((e) => e.notes?.trim());
  const sketchLines = sketches.length
    ? ["", "Sketched areas:", ...sketches.map((sk) => `${sk.label}`)]
    : [];
  const bodyLines = [
    "Plan notes:",
    planNotes || "(none)",
    ...(wireExport?.view.skipped.length
      ? ["", `No schematic path for ${wireExport.view.skipped.join(", ")}. Check the entry and target positions.`]
      : []),
    ...(withNotes.length ? ["", "Per-electrode notes:"] : []),
    ...withNotes.map((e) => `${e.name}: ${e.notes}`),
    ...sketchLines,
  ];
  const lines = wrap(bodyLines.join("\n"), 12.1, 12);
  const perPage = 24;
  const pages = Math.ceil(lines.length / perPage);
  for (let i = 0; i < pages; i++) {
    const slide = addTitleSlide(i === 0 ? "Notes" : `Notes ${i + 1} of ${pages}`);
    slide.addText(lines.slice(i * perPage, (i + 1) * perPage).join("\n"), {
      x: 0.5, y: 1.3, w: 12.3, h: 5.6, fontSize: 12,
      fontFace: "Arial", valign: "top", color: "182430",
    });
  }

  await pptx.writeFile({ fileName: filename.endsWith(".pptx") ? filename : `${filename}.pptx` });
}
