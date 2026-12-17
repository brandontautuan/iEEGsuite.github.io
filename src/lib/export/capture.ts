import { toPng, toSvg } from "html-to-image";
import type { ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { W, H } from "../cortex";
import type { FreehandSketch } from "../../types";

export type CapturedView = { image: string; label: string };

export function captureFlatFigure(node: HTMLElement, pixelRatio: number) {
  return toPng(node, { pixelRatio, cacheBust: true, style: { margin: "0" }, backgroundColor: "#fff" });
}

// Use fixed output dimensions regardless of window size and sidebar width.
// Copy the canvas synchronously. Safari can omit it from SVG foreignObjects.
export async function captureBrain(surface: HTMLCanvasElement, marks: ReactElement, pixelRatio: number) {
  const output = document.createElement("canvas");
  output.width = W * pixelRatio;
  output.height = H * pixelRatio;
  // Use the CPU readback path for repeatable PNG and slide pixels. WebKit's
  // accelerated renderer can vary color rounding at translucent edges.
  const ctx = output.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(surface, 0, 0, output.width, output.height);

  // Only mount the clean annotation layer for the duration of the export.
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:${H}px;pointer-events:none`;
  // Keep the offscreen positioning outside the element being rasterized.
  const layer = document.createElement("div");
  layer.style.cssText = "width:100%;height:100%";
  host.appendChild(layer);
  document.body.appendChild(host);
  const root = createRoot(layer);
  try {
    flushSync(() => root.render(marks));
    // Draw directly at export resolution without another full-size canvas.
    const overlay = await loadImage(await toSvg(layer));
    ctx.drawImage(overlay, 0, 0, output.width, output.height);
    return output.toDataURL("image/png");
  } finally {
    root.unmount();
    host.remove();
  }
}

/** Fetch a same-origin (public/) image and return it as a base64 data URL. */
export async function fetchImageAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/** Rasterize freehand sketches alone (transparent background) at the given reference size. */
export function rasterizeSketches(sketches: FreehandSketch[], width: number, height: number): string | null {
  if (sketches.length === 0) return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  sketches.forEach((sk) => {
    if (sk.points.length < 3) return;
    ctx.beginPath();
    sk.points.forEach((p, i) => {
      const x = p.x * width;
      const y = p.y * height;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.globalAlpha = sk.opacity;
    ctx.fillStyle = sk.color;
    ctx.fill();
  });
  ctx.globalAlpha = 1;
  return canvas.toDataURL("image/png");
}

/** Crop a data-URL image to a horizontal half (left or right). Returns a new data-URL. */
export async function cropHalf(dataUrl: string, side: "left" | "right"): Promise<string> {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  const halfW = img.width / 2;
  canvas.width = halfW;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d")!;
  const sx = side === "left" ? 0 : halfW;
  ctx.drawImage(img, sx, 0, halfW, img.height, 0, 0, halfW, img.height);
  return canvas.toDataURL("image/png");
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function getImageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return loadImage(dataUrl).then((img) => ({ width: img.width, height: img.height }));
}
