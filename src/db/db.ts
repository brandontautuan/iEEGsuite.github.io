import Dexie, { type Table } from "dexie";
import { isFigureId, saveFigurePref } from "../lib/figures";
import type { AnatomyRecord, Electrode, FigureId, FreehandSketch, IeegPlanFile, TextAnnotation } from "../types";

export interface SessionMeta {
  key: string; // fixed key "current"
  patientLabel: string;
  planNotes: string;
  /** Figure the plan is drawn on. Missing on sessions saved before figures existed = "legacy". */
  figure?: FigureId;
  /** Preserve SVG stacking order across IndexedDB reads, which otherwise sort by UUID. */
  sketchIds?: string[];
  textIds?: string[];
  updatedAt: string;
}

// Note: `anatomy` holds the libraries for *every* figure. Records carry a `figure` field
// (missing = "legacy"); it isn't indexed because the whole table is small and is loaded and
// filtered in memory, so no schema version bump is needed.
class IeegMapDB extends Dexie {
  electrodes!: Table<Electrode, string>;
  anatomy!: Table<AnatomyRecord, string>;
  session!: Table<SessionMeta, string>;
  sketches!: Table<FreehandSketch, string>;
  texts!: Table<TextAnnotation, string>;

  constructor() {
    super("ieegmap-db");
    this.version(1).stores({
      electrodes: "id, order, type, name",
      anatomy: "id, targetName, category",
      session: "key",
    });
    this.version(2).stores({
      electrodes: "id, order, type, name",
      anatomy: "id, targetName, category",
      session: "key",
      configOverride: "key",
    });
    this.version(3)
      .stores({
        electrodes: "id, order, type, name",
        anatomy: "id, targetName, category",
        session: "key",
        configOverride: null,
        sketches: "id",
      });
    // v4 adds free-standing text annotations.
    this.version(4).stores({
      electrodes: "id, order, type, name",
      anatomy: "id, targetName, category",
      session: "key",
      sketches: "id",
      texts: "id",
    });
  }
}

export const db = new IeegMapDB();

export async function hasStoredSession(): Promise<boolean> {
  const [electrodeCount, sketchCount, textCount, session] = await Promise.all([
    db.electrodes.count(),
    db.sketches.count(),
    db.texts.count(),
    db.session.get("current"),
  ]);
  return electrodeCount > 0 || sketchCount > 0 || textCount > 0 || !!(session?.patientLabel || session?.planNotes);
}

/** Figure the stored session was made on, or null when no session is stored. */
export async function getStoredSessionFigure(): Promise<FigureId | null> {
  const session = await db.session.get("current");
  if (!session) return null;
  return session.figure ?? "legacy";
}

export async function clearSession(): Promise<void> {
  await db.transaction("rw", db.electrodes, db.session, db.sketches, db.texts, async () => {
    await db.electrodes.clear();
    await db.sketches.clear();
    await db.texts.clear();
    await db.session.clear();
  });
}

/** Starts an empty plan on the given figure (used by the welcome page before opening the planner). */
export async function startNewPlan(figure: FigureId): Promise<void> {
  await savePlanSession({ figure, electrodes: [], sketches: [], texts: [], patientLabel: "", planNotes: "" });
  saveFigurePref(figure);
}

/** Stores an imported .ieegmap project as the current session (the planner loads it on open). */
export async function savePlanToDb(file: IeegPlanFile): Promise<void> {
  const figure: FigureId = isFigureId(file.figure) ? file.figure : "legacy";
  await savePlanSession({ ...file, figure });
  saveFigurePref(figure);
}

type PlanSession = Pick<IeegPlanFile, "electrodes" | "sketches" | "texts" | "patientLabel" | "planNotes"> & { figure: FigureId };

/** Use the same atomic write for imported files and planner edits. */
export async function savePlanSession(plan: PlanSession, autosave = false): Promise<void> {
  const { electrodes, figure, patientLabel, planNotes } = plan;
  const sketches = plan.sketches ?? [], texts = plan.texts ?? [];
  await db.transaction("rw", db.electrodes, db.session, db.sketches, db.texts, async tx => {
    const writes = [
      db.electrodes.clear(), db.electrodes.bulkAdd(electrodes),
      db.sketches.clear(), db.sketches.bulkAdd(sketches),
      db.texts.clear(), db.texts.bulkAdd(texts),
      db.session.put({
        key: "current", patientLabel: patientLabel ?? "", planNotes: planNotes ?? "", figure,
        sketchIds: sketches.map(s => s.id), textIds: texts.map(t => t.id), updatedAt: new Date().toISOString(),
      }),
    ];
    // Submit the whole autosave before yielding. A reload can otherwise interrupt
    // the implicit commit while the browser is delivering request callbacks.
    if (autosave) tx.idbtrans.commit?.();
    await Promise.all(writes);
  });
}
