import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useStore } from "../store/useStore";
import type { Cortex } from "../lib/cortex";
import { resolveWires } from "../lib/depthWires";
import type { Electrode } from "../types";

const GRIP = (
  <svg width="12" height="14" viewBox="0 0 14 14" fill="none">
    {[3, 7, 11].map((y) =>
      [4, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.1} fill="var(--faint)" />)
    )}
  </svg>
);

const cellInputStyle: React.CSSProperties = {
  width: "100%",
  fontSize: 12,
  border: "1px solid var(--line)",
  borderRadius: 4,
  padding: "4px 6px",
  background: "var(--surface)",
};

export default function ElectrodeRow({
  electrode,
  surface,
  revealWires,
  checked,
  onToggleChecked,
}: {
  electrode: Electrode;
  surface: Cortex | null;
  revealWires: () => void;
  checked: boolean;
  onToggleChecked: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: electrode.id,
  });
  const selectedId = useStore((s) => s.selectedId);
  const hoveredId = useStore((s) => s.hoveredId);
  const setSelected = useStore((s) => s.setSelected);
  const setHovered = useStore((s) => s.setHovered);
  const renameElectrode = useStore((s) => s.renameElectrode);
  const updateElectrode = useStore((s) => s.updateElectrode);
  const removeElectrode = useStore((s) => s.removeElectrode);
  const is3D = useStore((s) => s.figure === "3d");
  const countId = useId();

  const [moreOpen, setMoreOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(electrode.name);
  const [nameError, setNameError] = useState<string | null>(null);

  useEffect(() => {
    setNameDraft(electrode.name);
    setNameError(null);
  }, [electrode.name]);

  const isActive = electrode.id === selectedId || electrode.id === hoveredId;
  const isGrid = electrode.type === "grid";

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const commitName = () => {
    if (nameDraft.trim() === electrode.name) {
      setNameError(null);
      return;
    }
    const res = renameElectrode(electrode.id, nameDraft);
    if (!res.ok) {
      setNameError(res.message);
    } else {
      setNameError(null);
    }
  };

  const toggleSelect = () => setSelected(selectedId === electrode.id ? null : electrode.id);

  return (
    <div ref={setNodeRef} style={style}>
      <div
        className="electrode-columns"
        onMouseEnter={() => setHovered(electrode.id)}
        onMouseLeave={() => setHovered(null)}
        onClick={toggleSelect}
        style={{
          alignItems: "center",
          padding: "6px 8px",
          borderLeft: `3px solid ${electrode.color}`,
          borderBottom: "1px solid var(--line)",
          background: isActive ? "var(--accent-soft)" : "transparent",
          cursor: "pointer",
          transition: "background 0.1s ease",
        }}
      >
        <span {...attributes} {...listeners} style={{ cursor: "grab", display: "flex", touchAction: "none" }}>
          {GRIP}
        </span>

        <input
          className="mono"
          aria-label="Electrode name"
          onFocus={() => setSelected(electrode.id)}
          value={nameDraft}
          // Grid/strip names are commonly mixed case (LGridA), so only trajectory
          // electrodes get the uppercase nomenclature treatment.
          onChange={(e) => setNameDraft(isGrid ? e.target.value : e.target.value.toUpperCase())}
          onBlur={commitName}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          onClick={(e) => e.stopPropagation()}
          style={{ ...cellInputStyle, fontWeight: 700 }}
        />

        <input
          value={electrode.entryName}
          title={electrode.entryName}
          aria-label={`Entry for ${electrode.name}`}
          onChange={(e) => updateElectrode(electrode.id, { entryName: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          placeholder="Entry"
          style={cellInputStyle}
        />

        <input
          value={electrode.targetName}
          title={electrode.targetName}
          aria-label={`Target for ${electrode.name}`}
          onChange={(e) => updateElectrode(electrode.id, { targetName: e.target.value })}
          onClick={(e) => e.stopPropagation()}
          placeholder="Target"
          style={cellInputStyle}
        />

        <input
          type="checkbox"
          checked={checked}
          onClick={(e) => e.stopPropagation()}
          onChange={onToggleChecked}
          title="Select for bulk actions (mirror or delete)"
          style={{ width: 14, height: 14, cursor: "pointer", justifySelf: "center" }}
        />

        <button
          type="button"
          className="btn btn-ghost electrode-delete"
          aria-label={`Delete ${electrode.name}`}
          title={`Delete electrode ${electrode.name}`}
          onClick={(e) => {
            e.stopPropagation();
            if (window.confirm(`Delete electrode ${electrode.name}?`)) removeElectrode(electrode.id);
          }}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7" />
          </svg>
        </button>

        <button
          className="btn btn-ghost btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            setMoreOpen((v) => !v);
          }}
          aria-label={`Options for ${electrode.name}`}
          aria-expanded={moreOpen}
          title={is3D && !isGrid ? "Length, visibility, contacts, notes and color" : "Visibility, notes and color"}
          style={{ padding: 0, height: 26, fontSize: 18, color: electrode.notes ? "var(--accent)" : "var(--muted)" }}
        >
          &#8942;
        </button>
      </div>

      {surface && !isGrid && electrode.showTarget !== false && (moreOpen || selectedId === electrode.id) && (
        <LengthControl electrode={electrode} surface={surface} revealWires={revealWires} />
      )}

      {!moreOpen && !isGrid && electrode.showTarget === false && (
        <div className="entry-only">
          <span>Entry only</span>
          <button className="btn btn-ghost btn-sm" onClick={() => updateElectrode(electrode.id, { showTarget: true })}>
            Show target
          </button>
        </div>
      )}

      {nameError && (
        <div style={{ color: "var(--danger)", fontSize: 11.5, padding: "2px 12px 4px" }}>{nameError}</div>
      )}

      {moreOpen && (
        <div
          style={{
            padding: "10px 12px 14px",
            display: "flex",
            flexDirection: "column",
            gap: 10,
            borderBottom: "1px solid var(--line)",
            background: "var(--surface-2)",
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <label style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 13, cursor: "pointer" }}>
            {electrode.type === "grid" ? <>
              <input type="checkbox" checked={!!electrode.contactNumbers}
                onChange={e => updateElectrode(electrode.id, { contactNumbers: e.target.checked })} />
              Show contact numbers
            </> : <>
              <input type="checkbox" checked={electrode.showTarget !== false}
                onChange={e => updateElectrode(electrode.id, { showTarget: e.target.checked })} />
              {is3D ? "Show target and wire" : "Show target marker"}
            </>}
          </label>
          {electrode.type === "grid" && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div className="field" style={{ width: 72 }}>
                <label>Rows</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={electrode.rows}
                  onChange={(e) =>
                    updateElectrode(electrode.id, {
                      rows: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                    } as Partial<Electrode>)
                  }
                />
              </div>
              <div className="field" style={{ width: 72 }}>
                <label>Columns</label>
                <input
                  type="number"
                  min={1}
                  max={16}
                  value={electrode.cols}
                  onChange={(e) =>
                    updateElectrode(electrode.id, {
                      cols: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                    } as Partial<Electrode>)
                  }
                />
              </div>
              <div className="field" style={{ flex: 1, minWidth: 130 }}>
                <label>Rotation ({Math.round(electrode.rotation)}&#176;)</label>
                <input
                  type="range"
                  min={0}
                  max={359}
                  step={1}
                  value={((electrode.rotation % 360) + 360) % 360}
                  onChange={(e) =>
                    updateElectrode(electrode.id, { rotation: Number(e.target.value) } as Partial<Electrode>)
                  }
                />
              </div>
            </div>
          )}
          {is3D && !isGrid && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "5px 12px", alignItems: "center" }}>
              <div className="field" style={{ flex: "1 1 155px", minWidth: 0 }}>
                <label htmlFor={countId}>Schematic contacts</label>
                <input
                  id={countId}
                  aria-describedby={countId + "-hint"}
                  type="number"
                  min={1}
                  step={1}
                  placeholder="Unknown"
                  value={electrode.contactCount ?? ""}
                  onChange={(e) => {
                    const input = e.currentTarget;
                    if (!input.validity.valid) return;
                    const contactCount = input.value === "" ? undefined : input.valueAsNumber;
                    if (contactCount !== undefined && !Number.isSafeInteger(contactCount)) return;
                    updateElectrode(electrode.id, { contactCount });
                  }}
                />
              </div>
              <small id={countId + "-hint"} style={{ color: "var(--muted)", flex: "1 1 178px", fontSize: 12, lineHeight: 1.4 }}>
                With <strong>Show wires</strong> on, contacts are evenly spaced for illustration.
              </small>
            </div>
          )}
          <div className="field">
            <label>Notes</label>
            <textarea
              style={{ resize: "vertical" }}
              value={electrode.notes}
              onChange={(e) => updateElectrode(electrode.id, { notes: e.target.value })}
              rows={2}
              placeholder="Optional notes"
            />
          </div>
          <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 10 }}>
            <div className="field" style={{ maxWidth: 140 }}>
              <label>Color</label>
              <input
                type="color"
                value={electrode.color}
                onChange={(e) => updateElectrode(electrode.id, { color: e.target.value })}
                style={{ height: 32, padding: 3, cursor: "pointer" }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function LengthControl({ electrode, surface, revealWires }: {
  electrode: Exclude<Electrode, { type: "grid" }>;
  surface: Cortex;
  revealWires: () => void;
}) {
  const axis = useMemo(() => {
    const [wire] = resolveWires([electrode], 1, surface.locate).paths;
    return wire && surface.wireLength(wire);
  }, [electrode, surface]);
  const track = useRef<HTMLInputElement>(null);
  const drag = useRef<typeof axis | null>(null);
  const finish = () => {
    if (!drag.current) return;
    drag.current = null;
    useStore.getState().endHistoryBatch();
  };
  useEffect(() => {
    track.current?.scrollIntoView({ block: "nearest" });
    // Let the browser own the range thumb. Explicit pointer capture on the
    // input interrupts native range dragging in WebKit.
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("blur", finish);
    return () => {
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("blur", finish);
      finish();
    };
  }, []);
  if (!axis) return null;
  const value = Math.round(axis.value);
  return (
    <label className="wire-length" title="Move the × along the wire. Length is estimated on the reference brain.">
      Model length
      <input ref={track} type="range" aria-label={`Model length for ${electrode.name}`}
        min={Math.round(axis.min)} max={Math.round(axis.max)} step="1"
        value={value} aria-valuetext={`${value} model mm`}
        onPointerDown={e => {
          if (!e.isPrimary || e.button !== 0) return;
          drag.current = axis;
          useStore.getState().beginHistoryBatch();
        }}
        onBlur={finish}
        onChange={e => {
          const point = (drag.current ?? axis).at(e.currentTarget.valueAsNumber);
          revealWires();
          useStore.getState().updateElectrode(electrode.id,
            electrode.type === "lateral-medial" ? { target: point } : { lateralEnd: point });
        }} />
      <span>{value} mm</span>
    </label>
  );
}
