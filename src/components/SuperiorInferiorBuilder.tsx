import { useMemo, useState } from "react";
import { useStore } from "../store/useStore";
import type { LibraryId, Point, SIAnchor } from "../types";
import { FIGURES, figureImageUrl, figureUnit } from "../lib/figures";

type PickMode = "lateralStart" | "lateralEnd";

const PICK_LABELS: Record<PickMode, string> = {
  lateralStart: "Superior",
  lateralEnd: "Inferior",
};

// Coordinates here are in the native pixel space of the figure being edited.
function makeEmptyDraft(figure: LibraryId): SIAnchor {
  const { width, height } = FIGURES[figure];
  return {
    lateralStart: [width * 0.2, height * 0.1],
    lateralEnd: [width * 0.2, height * 0.25],
    preferredEntry: "",
    targetName: "",
  };
}

// The legacy config keeps its original storage key so any queue already in progress survives.
const STORAGE_KEY = "ieegmap-si-builder-changes";
const storageKey = (figure: LibraryId) => (figure === "legacy" ? STORAGE_KEY : `${STORAGE_KEY}-${figure}`);

/** Edits one figure's S-I config. Remount (key={figure}) when the figure changes. */
export default function SuperiorInferiorBuilder({ figure }: { figure: LibraryId }) {
  const cfg = FIGURES[figure];
  const REF_W = cfg.width;
  const REF_H = cfg.height;
  const unit = figureUnit(figure); // marker sizes below were designed at legacy scale
  const emptyDraft = useMemo(() => makeEmptyDraft(figure), [figure]);
  const siRegions = useStore((s) => s.libraries[figure].siRegions);

  const [name, setName] = useState("");
  const [draft, setDraft] = useState<SIAnchor>(emptyDraft);
  const [pickMode, setPickMode] = useState<PickMode>("lateralStart");
  const [isExisting, setIsExisting] = useState(false);
  const [showMatches, setShowMatches] = useState(false);
  const [status, setStatus] = useState("");
  const [queued, setQueued] = useState<Record<string, SIAnchor>>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey(figure));
      return raw ? (JSON.parse(raw) as Record<string, SIAnchor>) : {};
    } catch {
      return {};
    }
  });

  const persistQueue = (next: Record<string, SIAnchor>) => {
    setQueued(next);
    try {
      window.localStorage.setItem(storageKey(figure), JSON.stringify(next));
    } catch {
      // Local persistence is best-effort; the current session still tracks the queue.
    }
  };

  const defaultKeys = useMemo(() => Object.keys(siRegions || {}).sort(), [siRegions]);

  const matches = useMemo(() => {
    const q = name.trim().toUpperCase();
    if (!q) return [];
    return defaultKeys.filter((k) => k.includes(q)).slice(0, 10);
  }, [defaultKeys, name]);

  const loadName = (raw: string) => {
    const q = raw.trim().toUpperCase();
    if (!q) {
      setStatus("Enter an electrode name.");
      return;
    }
    setName(q);
    setShowMatches(false);
    if (queued[q]) {
      setDraft(queued[q]);
      setIsExisting(true);
      setStatus(`Loaded ${q} from your builder queue. Adjust and save to update it.`);
      return;
    }
    if (siRegions && siRegions[q]) {
      setDraft(siRegions[q]);
      setIsExisting(true);
      setStatus(`Loaded ${q} from the default set. Adjust and save to queue an override.`);
      return;
    }
    setDraft(emptyDraft);
    setIsExisting(false);
    setPickMode("lateralStart");
    setStatus(`No existing entry for ${q}. Click the brain to place its 2 lateral points, then save.`);
  };

  const startNew = () => {
    setName("");
    setDraft(emptyDraft);
    setIsExisting(false);
    setPickMode("lateralStart");
    setStatus("New builder entry. Enter a name, click the brain to place its 2 lateral points, then save.");
  };

  const setPoint = (mode: PickMode, point: Point) => {
    const px = Math.round(point.x * REF_W);
    const py = Math.round(point.y * REF_H);
    setDraft((d) => ({ ...d, [mode]: [px, py] }));
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setPoint(pickMode, {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    });
    // Step through the 2 lateral trajectory points in order.
    const order: PickMode[] = ["lateralStart", "lateralEnd"];
    const next = order[(order.indexOf(pickMode) + 1) % order.length];
    setPickMode(next);
    setStatus(`${PICK_LABELS[pickMode]} updated. Now click to set ${PICK_LABELS[next]} (or pick a point above to edit either point).`);
  };

  const save = () => {
    const q = name.trim().toUpperCase();
    if (!q) {
      setStatus("Enter an electrode name before saving.");
      return;
    }
    const next = { ...queued, [q]: draft };
    persistQueue(next);
    setName(q);
    setIsExisting(true);
    setStatus(`Queued ${q} for JSON export (${Object.keys(next).length} queued total).`);
  };

  const removeQueued = (key: string) => {
    const next = { ...queued };
    delete next[key];
    persistQueue(next);
    if (key === name.trim().toUpperCase()) setIsExisting(false);
  };

  const clearQueue = () => {
    persistQueue({});
    setStatus("Builder export queue cleared. The default set was not changed.");
  };

  const exportJson = () => {
    const keys = Object.keys(queued);
    if (!keys.length) {
      setStatus("No builder entries are queued for export yet.");
      return;
    }
    downloadBlob(JSON.stringify(queued, null, 2), `${cfg.siRegionsFile.replace(/\.json$/, "")}-builder-updates.json`, "application/json");
    setStatus(`Exported ${keys.length} entr${keys.length === 1 ? "y" : "ies"}. Merge these keys into public/${cfg.siRegionsFile} manually.`);
  };

  const imageHref = figureImageUrl(figure);
  const queuedCount = Object.keys(queued).length;

  return (
    <div className="card" style={{ marginTop: 18, padding: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
        <div>
          <strong style={{ fontSize: 14 }}>Superior–Inferior Trajectory Builder</strong>
          <p style={{ margin: "5px 0 0", fontSize: 12.5, color: "var(--muted)", lineHeight: 1.45 }}>
            Click-to-build tool for superior-to-inferior electrodes (e.g. <span className="mono">LAI</span>,{" "}
            <span className="mono">RPF</span>). Place the lateral superior/inferior points (superior = dot,
            inferior = X), optionally add a preferred entry/target label, then export the queue as JSON to
            merge into <span className="mono">public/{cfg.siRegionsFile}</span> by hand ({cfg.label.toLowerCase()}).
          </p>
        </div>
        <div style={{ display: "flex", gap: 7 }}>
          <button className="btn btn-sm" onClick={exportJson} disabled={!queuedCount}>
            Export builder JSON ({queuedCount})
          </button>
          <button className="btn btn-sm" onClick={clearQueue} disabled={!queuedCount}>
            Clear queue
          </button>
          <button className="btn btn-sm" onClick={startNew}>New</button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <div style={{ flex: 1, position: "relative" }}>
          <input
            className="mono"
            value={name}
            onChange={(e) => {
              setName(e.target.value.toUpperCase());
              setShowMatches(true);
            }}
            onFocus={() => setShowMatches(true)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                loadName(name);
              }
              if (e.key === "Escape") setShowMatches(false);
            }}
            placeholder="Enter electrode name, e.g. LAI"
            style={{ width: "100%" }}
          />
          {showMatches && matches.length > 0 && (
            <div className="card" style={{ position: "absolute", zIndex: 30, top: "calc(100% + 4px)", left: 0, right: 0, padding: 4, maxHeight: 220, overflow: "auto" }}>
              {matches.map((k) => (
                <button
                  key={k}
                  className="btn btn-ghost"
                  style={{ width: "100%", justifyContent: "flex-start", textAlign: "left" }}
                  onClick={() => loadName(k)}
                >
                  <span className="mono" style={{ minWidth: 72 }}>{k}</span>
                  {queued[k] && <span className="badge" style={{ marginLeft: "auto", fontSize: 9.5 }}>Queued</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="btn btn-sm btn-primary" onClick={() => loadName(name)}>Load</button>
      </div>

      {isExisting && (
        <div style={{ marginTop: 8, fontSize: 11.5, color: "var(--accent)" }}>
          Editing {queued[name.trim().toUpperCase()] ? "a queued" : "an existing default-set"} entry. Saving updates the queue for this name.
        </div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 20, marginTop: 14 }}>
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 14 }}>
            <div className="field">
              <label>Preferred entry (label)</label>
              <input value={draft.preferredEntry ?? ""} onChange={(e) => setDraft({ ...draft, preferredEntry: e.target.value })} placeholder="e.g. Superior frontal sulcus" />
            </div>
            <div className="field">
              <label>Target name</label>
              <input value={draft.targetName ?? ""} onChange={(e) => setDraft({ ...draft, targetName: e.target.value })} placeholder="e.g. Insula (Left)" />
            </div>
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "0 0 10px" }}>
            {(Object.keys(PICK_LABELS) as PickMode[]).map((mode) => (
              <button
                key={mode}
                className={`btn btn-sm ${pickMode === mode ? "btn-primary" : ""}`}
                onClick={() => setPickMode(mode)}
              >
                {PICK_LABELS[mode]}
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <CoordinateField label="Superior X / Y" point={draft.lateralStart} onChange={(p) => setDraft({ ...draft, lateralStart: p })} />
            <CoordinateField label="Inferior X / Y" point={draft.lateralEnd} onChange={(p) => setDraft({ ...draft, lateralEnd: p })} />
          </div>

          <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            <button className="btn btn-primary btn-sm" onClick={save} disabled={!name.trim()}>
              {isExisting ? "Update queued entry" : "Add to queue"}
            </button>
            <button className="btn btn-sm" onClick={startNew}>Start new</button>
          </div>
          <div style={{ marginTop: 10, fontSize: 11.5, color: "var(--muted)", minHeight: 18 }}>{status}</div>
        </div>

        <div style={{ width: "100%", maxWidth: 800, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
            <span style={{ fontSize: 12, color: "var(--muted)" }}>
              Click to set <strong>{PICK_LABELS[pickMode].toUpperCase()}</strong>
            </span>
            <span className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
              ({Math.round(draft[pickMode][0])}, {Math.round(draft[pickMode][1])})
            </span>
          </div>
          <div style={{ border: "1px solid var(--line-strong)", borderRadius: 10, overflow: "hidden", background: "#fff" }}>
            <svg viewBox={`0 0 ${REF_W} ${REF_H}`} width="100%" style={{ display: "block", width: "100%", height: "auto", minHeight: 350, cursor: "crosshair" }} onClick={handleCanvasClick}>
              <image href={imageHref} x={0} y={0} width={REF_W} height={REF_H} />

              {/* Lateral trajectory: superior = dot, inferior = X. */}
              <line
                x1={draft.lateralStart[0]} y1={draft.lateralStart[1]}
                x2={draft.lateralEnd[0]} y2={draft.lateralEnd[1]}
                stroke="var(--accent)" strokeWidth={4 * unit}
              />
              <circle cx={draft.lateralStart[0]} cy={draft.lateralStart[1]} r={11 * unit} fill="var(--accent)" stroke="#fff" strokeWidth={3 * unit} />
              <XMark x={draft.lateralEnd[0]} y={draft.lateralEnd[1]} unit={unit} />
              <text x={draft.lateralStart[0] + 15 * unit} y={draft.lateralStart[1] - 10 * unit} fontSize={16 * unit} fontWeight={700} fill="var(--accent)" stroke="#fff" strokeWidth={4 * unit} paintOrder="stroke">SUPERIOR</text>
              <text x={draft.lateralEnd[0] + 15 * unit} y={draft.lateralEnd[1] - 10 * unit} fontSize={16 * unit} fontWeight={700} fill="var(--accent)" stroke="#fff" strokeWidth={4 * unit} paintOrder="stroke">INFERIOR</text>
            </svg>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8, fontSize: 11, color: "var(--muted)" }}>
            <span>Reference: {REF_W} × {REF_H} px</span>
            <span>Clicks advance through the 2 lateral points in order -- pick a button above to jump to one</span>
          </div>
        </div>

        {queuedCount > 0 && (
          <div>
            <strong style={{ fontSize: 12.5 }}>Queued for export ({queuedCount})</strong>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 8 }}>
              {Object.keys(queued).sort().map((k) => (
                <div key={k} className="card" style={{ padding: "6px 10px", display: "flex", alignItems: "center", gap: 10 }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>{k}</span>
                  <span style={{ fontSize: 11, color: "var(--muted)", flex: 1 }}>
                    {(queued[k].targetName || queued[k].preferredEntry) && (
                      <>
                        {queued[k].targetName || "—"} · entry: {queued[k].preferredEntry || "—"} ·{" "}
                      </>
                    )}
                    superior ({queued[k].lateralStart[0]}, {queued[k].lateralStart[1]}) → inferior ({queued[k].lateralEnd[0]}, {queued[k].lateralEnd[1]})
                  </span>
                  <button className="btn btn-ghost btn-sm" onClick={() => loadName(k)}>Edit</button>
                  <button className="btn btn-ghost btn-sm btn-danger" onClick={() => removeQueued(k)}>Remove</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function XMark({ x, y, unit }: { x: number; y: number; unit: number }) {
  // Change 11 below to adjust the Click-to-Build X-marker size (scaled per figure by `unit`).
  const r = 11 * unit;
  return (
    <>
      <line x1={x - r} y1={y - r} x2={x + r} y2={y + r} stroke="var(--danger)" strokeWidth={5 * unit} />
      <line x1={x - r} y1={y + r} x2={x + r} y2={y - r} stroke="var(--danger)" strokeWidth={5 * unit} />
    </>
  );
}

function CoordinateField({ label, point, onChange }: { label: string; point: [number, number]; onChange: (p: [number, number]) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div style={{ display: "flex", gap: 6 }}>
        <input type="number" value={Math.round(point[0])} onChange={(e) => onChange([Number(e.target.value), point[1]])} />
        <input type="number" value={Math.round(point[1])} onChange={(e) => onChange([point[0], Number(e.target.value)])} />
      </div>
    </div>
  );
}

function downloadBlob(content: string, filename: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
