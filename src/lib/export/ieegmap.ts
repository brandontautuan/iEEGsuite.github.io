import type { IeegPlanFile, Point } from "../../types";
import { isFigureId } from "../figures";

function validPoint(p: Point) {
  return p && Number.isFinite(p.x) && p.x >= 0 && p.x <= 1 &&
    Number.isFinite(p.y) && p.y >= 0 && p.y <= 1 &&
    (p.depth == null || Number.isFinite(p.depth));
}

function validLayer(item: { id: string; color: string }, ids: Set<string>) {
  if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id) ||
    typeof item.color !== "string" || !/^#[\da-f]{6}$/i.test(item.color)) return false;
  ids.add(item.id);
  return true;
}

/** Validate the entire file before replacing the last usable local session. */
export function parsePlanFile(text: string): IeegPlanFile {
  const plan = JSON.parse(text) as IeegPlanFile;
  if (!plan || !Array.isArray(plan.electrodes) || !Array.isArray(plan.sketches ?? []) ||
      !Array.isArray(plan.texts ?? []) || (plan.figure != null && !isFigureId(plan.figure)) ||
      typeof (plan.patientLabel ?? "") !== "string" || typeof (plan.planNotes ?? "") !== "string") {
    throw new Error("This file is not a supported iEEGmap plan.");
  }
  const ids = new Set<string>();
  for (const [i, e] of plan.electrodes.entries()) {
    const invalid = new Error(`Check electrode ${i + 1} in the imported plan. The saved plan is unchanged.`);
    if (!validLayer(e, ids) || typeof e.name !== "string" || !e.name.trim()) throw invalid;
    // Older files may lack notes and visibility. IndexedDB skips rows without an order key.
    e.notes ??= "";
    e.entryName ??= "";
    e.targetName ??= "";
    e.showTarget ??= true;
    if (![e.notes, e.entryName, e.targetName].every(s => typeof s === "string") ||
        typeof e.showTarget !== "boolean") throw invalid;
    if (e.type !== "grid" && e.contactCount !== undefined &&
        (!Number.isSafeInteger(e.contactCount) || e.contactCount < 1)) throw invalid;
    if (e.type === "grid") {
      if (![e.rows, e.cols].every(n => Number.isInteger(n) && n >= 1 && n <= 16) ||
          ![e.width, e.height].every(n => Number.isFinite(n) && n > 0) ||
          !Number.isFinite(e.rotation) || !validPoint(e.center)) throw invalid;
    } else if (e.type === "lateral-medial") {
      if (!validPoint(e.entry) || !validPoint(e.target)) throw invalid;
    } else if (e.type === "superior-inferior") {
      if (!validPoint(e.lateralStart) || !validPoint(e.lateralEnd)) throw invalid;
    } else throw invalid;
  }
  if (plan.electrodes.some(e => !Number.isInteger(e.order))) {
    plan.electrodes.forEach((e, i) => { e.order = i; });
  }
  for (const sketch of plan.sketches ?? []) {
    if (!validLayer(sketch, ids) || !Array.isArray(sketch.points) || sketch.points.length < 3 ||
        !sketch.points.every(validPoint) || !Number.isFinite(sketch.opacity) || typeof sketch.label !== "string") {
      throw new Error("Check the drawn areas in the imported plan. The saved plan is unchanged.");
    }
  }
  for (const label of plan.texts ?? []) {
    if (!validLayer(label, ids) || !validPoint(label.position) ||
        typeof label.content !== "string" || !Number.isFinite(label.fontSize)) {
      throw new Error("Check the text labels in the imported plan. The saved plan is unchanged.");
    }
  }
  return plan;
}

export function saveIeegmapFile(file: IeegPlanFile, filename: string) {
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".ieegmap") ? filename : `${filename}.ieegmap`;
  link.click();
  URL.revokeObjectURL(url);
}
