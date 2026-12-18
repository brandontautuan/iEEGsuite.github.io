# iEEGmap

Plan intracranial EEG electrodes in the browser on a 3D reference brain or a 2D drawing.

https://ieegsuite.github.io/ieegmap/

**For iEEG planning only. Not intended to replace physician assessment or approved for clinical use.**

## Stack

React + TypeScript + Vite · Zustand · Dexie (IndexedDB) · dnd-kit · PptxGenJS · jsPDF ·
html-to-image · PapaParse

## Data & privacy

All plan data (electrodes, notes, ordering) autosaves to **IndexedDB in the current
browser only**. Nothing is uploaded anywhere. Clearing browser storage / using a
different browser or device means the saved session won't be there — use **Export →
Save .ieegmap** regularly and/or **Export PDF/PNG/PPTX** for anything you need to keep.

## Basic use cases

### Start a plan

- **New Plan** (Home) starts an empty plan and takes you to the Planner. If a session is
  already saved in this browser, you'll be asked to confirm before it's discarded.
- **Restore Last Session** reloads the plan autosaved to this browser's IndexedDB, even
  if it contains only a case label or notes. If autosave fails, use **Save .ieegmap**
  before closing or refreshing the page.
- **Import .ieegmap** loads a previously exported `.ieegmap` file (see Export below) —
  useful for moving a plan between browsers/devices or reopening an archived case.

### Add an electrode

In the Planner, **+ Add Electrode** opens the placement dialog. Escape closes
the dialog without changing the selected electrode.

In 3D, use **General marker** to start without an anatomical preset. Choose a side,
keep the suggested name or type your own, then choose **Add marker**. The new wire
appears in both views of that hemisphere. Drag its solid dot and X in the upper
view to position it. You can edit the name, entry and target labels in its row.

1. **Library** — browse the full anatomical library (see Nomenclature below), filter by
   target/entry/code, and check off one or more entries to place at once. Rows already in
   your plan are marked "Added" and cannot be selected again. Selections carry across
   searches. **Add Selected** places the whole set, and **Undo** removes it in one step.
2. **By Name** — type a name (e.g. `LTAI`, `LTMI`, `LAI`) and the app places it
   automatically. A library match uses the preset positions and entry/target
   labels. Otherwise the app falls back to parsing the name as a
   standard lateral‑medial or superior‑inferior code and places an approximate position
   from the region grid for you to verify.
3. **Create** — build a name from dropdowns (side / lobe / A‑M‑P / S‑M‑I, or side / A‑P /
   structure code) without needing to know the code by heart, and place it at a default
   position you then drag into place.
4. **Grid/Strip** — choose the side and contact layout, then drag the array into place.
5. **By Target** — search anatomical targets by name (e.g. "Amygdala") and place both
   target and entry from the library match.

### Work the canvas

- **Drag** an entry or target marker to reposition it.
- **Click** an electrode (on the canvas or in the side list) to select it — arrow keys
  nudge the selection by 2 px (hold Shift for 10 px), `Delete`/`Backspace` removes it,
  `Esc` deselects.
- **Mirror to R/L** duplicates the selected electrode to the opposite hemisphere with the
  side flipped in its name.
- **Show Names** toggles marker labels on the canvas.
- **Draw Area** lets you trace a freehand sketch (e.g. to mark a resection or lesion
  outline) in a color/opacity you choose; sketches are listed and manageable below the
  electrode table.
- **Undo / Redo** (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`) covers electrode and sketch edits.
- Use the trash button on an electrode row to delete the entire electrode. Confirm
  its name, or choose **Cancel** to keep it. **Undo** restores a deleted electrode.
- Use the **⋮** menu for visibility, notes and color. Unchecking **Show target and wire**
  keeps the entry dot and name in both 3D views of its hemisphere. The row says
  **Entry only** and offers **Show target**
  to bring the rest back. Grid rows have a **Show contact numbers** checkbox instead.
- Drag rows by their grip handle to reorder the electrode list (order carries into
  exports).

### Export / save

- **Save .ieegmap** downloads the full plan (electrodes, sketches, notes, patient label)
  as a `.ieegmap` JSON file — re-import it later via **Import .ieegmap** on Home.
- **Export PNG / PDF / PPTX** use standard angles in 3D. PDF and PowerPoint also
  include an electrode table and notes. Download the files you want to keep.

### Maintain the anatomical library

the Anatomy Library page lets you browse, search, add, edit, delete, and
import/export (CSV or JSON) the target/entry records used by the **Library** and **By
Target** tabs. Two click-to-build tools are also available as tabs on that page:

- **Click-to-build** — look up or start a lateral‑medial library record, click directly
  on the brain template to set its target and entry points, then export queued changes
  as CSV.
- **Click-to-build (S–I)** — the equivalent tool for superior‑to‑inferior trajectory
  electrodes (see Nomenclature below): click through the four points of a trajectory
  (lateral start/end, medial start/end), queue as many electrodes as you like, and
  export the queue as JSON to merge by hand into `public/superior-inferior-regions.json`.

## Electrode nomenclature

iEEGmap electrodes fall into two placement styles, distinguished by name.

### Lateral–medial (4-letter code)

Format: `[Side][Lobe][A/M/P][S/M/I]`, e.g. `LTMI` = Left Temporal Middle Inferior.

| Position | Codes |
| --- | --- |
| Side | `L` Left · `R` Right |
| Lobe | `F` Frontal · `T` Temporal · `P` Parietal · `O` Occipital · `I` Insular · `C` Cingulate |
| Anterior/Middle/Posterior | `A` · `M` · `P` |
| Superior/Middle/Inferior | `S` · `M` · `I` |

A lateral‑medial electrode has one **entry** point and one **target** point, connected by
a straight trajectory line. If the exact name matches an entry in the anatomical library
(e.g. `LTAI`), it's placed at that library's curated coordinates with real target/entry
labels. Otherwise, a valid 4-letter code is placed approximately from
`brain-regions.json`'s Anterior/Middle/Posterior × Superior/Middle/Inferior grid for that
side/lobe quadrant — always verify and drag into the correct position before use. Names
that don't parse as a 4-letter code (e.g. a name describing a lesion) are still accepted
and placed manually at a default position.

### Superior–inferior (trajectory code)

Format: `[Side][A/P][Structure code]`, e.g. `LAI`, `RPF`. Unlike the lateral‑medial code,
the structure code (the last 1–2 characters) is free text you define — the Manual tab
caps it at 2 characters, but it isn't a fixed lookup table like `LOBE_CODES` above. Pick a
convention that fits your unit (e.g. `I` for Insula, `F` for Frontal) and keep it
consistent with the names you use in `superior-inferior-regions.json`.

A superior‑inferior electrode has **four** points instead of two: a lateral start/end
pair (rendered as filled circles with a connecting line, over the Lateral quadrant of the
template) and a medial start/end pair (rendered as X marks with a connecting line, over
the Medial quadrant). This models a trajectory that runs from a superior/lateral entry
down to an inferior/medial target. If the exact name matches a key in
`superior-inferior-regions.json`, all four points are placed from that config; otherwise
it's added manually via the Manual tab and positioned by dragging, or built with the
Anatomical Library's S–I click-to-build tool.

### Mirroring and lesion names

**Mirror to R/L** requires the electrode's name to start with `L` or `R`; it flips that
leading letter and mirrors coordinates horizontally (using the matching library entry for
the new name when one exists) to produce the equivalent electrode on the opposite
hemisphere. Custom paths retain their picked depth and hidden targets stay hidden.
The two surfaces are asymmetric, so review mirrored placements. A reflected point
outside the other hemisphere's surface bounds cannot form a wire.
Mirroring stops if the mirrored name is already in your plan. Free-form lesion
markers named e.g. `LLESA`, `LLESB`, … auto-increment the trailing letter per side so you
don't have to track which suffixes are already in use.

## Brain figures

**3D** is the default on first use. Click a brain to enlarge that view. Scroll over
the point you want to inspect or use **+** and **−** to zoom from 100% to 400%.
Shift-drag to pan. **All views** or Escape returns to the four views.

Drag the brain to rotate it. The view name follows the camera. **Oblique** means
you are looking at the hemisphere from an angle between standard views. The
abbreviations at the edges show which directions are on screen.

The red lines mark where three fixed reference planes meet the visible surface
of the template brain. They rotate, zoom and pan with it. A line can curve or
disappear behind a fold. These guides have no patient-specific MRI calibration.

In 3D, **●** marks the entry and **×** marks the target. Each valid depth
electrode appears in both views of its hemisphere. A faint dashed line connects
the two points in each view. Select an electrode to highlight its whole path
in both views. Choose **Show wires** to see the shaft through a translucent
brain. Names move around neighboring markers as you rotate. A thin line links
a displaced name to its marker in crowded views.

Drag solid markers to reposition them. Faded markers are read-only projections
from the other view or points behind the opaque surface. Rotate the brain or
switch views to reach the original handles. Looking straight down a lead can
put the X over the dot. Zoom out or pan to bring cropped points back into view.

Double-click the background or choose **Reset** to restore the starting angle
and zoom. In a focused view, arrow keys move only the selected editable
markers visible in that view.

### Export standard angles or the current view

By default, 3D exports use the standard left and right lateral and medial angles.
Rotating, zooming, panning or selecting a lead has no effect on these images.
**Current angle** includes the selection highlight. Exporting leaves the
on-screen camera untouched. PowerPoint keeps the original overview and hemisphere
markers and names editable.

Choose **Current angle** beside the export buttons to capture the visible
angle, zoom and pan. With one view enlarged, only that view appears in the capture.
With all four visible, the capture preserves each rotation.

- **PNG** saves the capture as a single 3072 × 1860 image.
- **PDF** opens with the capture, followed by the standard overview.
- **PowerPoint** opens with the capture as the first slide, followed by the
  standard slides.

Files created with this option have `_current` in their names. Select **Standard** to
return to standard exports. Reopening a plan resets the cameras and this option.

### See depth wires and export multiple angles

Select a marker or open **⋮** beside a depth electrode to adjust **Model length**.
Drag left to shorten the wire or right to extend it. The entry stays fixed and the
X moves along the wire. The slider uses the available space in the reference
model, so some presets already start at their longest position. Dragging an
interior X directly changes its direction at the current viewing depth.

Lengths are approximate straight-line distances on the template in millimeters.
They do not measure an implant in a patient. Changing length leaves the target
label as entered. It does not confirm which structure the X reaches.

In 3D, drag **Brain opacity** left to reveal the wires. At **0%** the cortical
surface and red guides disappear. At **100%** the solid brain and dashed paths
return. **Show wires** switches between the solid view and the last translucent
setting (initially 45%). The slider affects the overview, enlarged view and exports.
Rotate the brain to see a wire from the side if its ends appear to overlap.

A dot marks the entry and an X marks the target. Drag the original
markers to adjust them. The other end appears in the same view for reference.

If the brain fails to load, **Retry 3D** keeps the current plan open. You can still
save the plan file. Image and slide exports wait for the 3D model to load.

With wires on, **Export PPTX** also generates a front view, both side views and
a top view. Each uses the selected opacity and a fixed camera even when the
planner is zoomed or rotated. **Show Names** adds editable labels to the rendered
images. Larger cases split into groups of up to 13 wires per hemisphere. With
wires off, the extra views are omitted.

Each wire is a schematic stereo-EEG lead between two planned points. To show
metallic bands, open the electrode’s **⋮** menu and enter a count in **Schematic
contacts**. Leave it blank for just the shaft. The count is saved with the plan.
The bands are evenly spaced for illustration. No measured contact locations or
implant depths are inferred. A lead viewed end-on may look like a dot. Rotate
the view to see the bands from the side.

Grids and hidden targets are
excluded. If the two points coincide, fall on different hemispheres or have no
surface depth, the planner lists the affected names and skips those wires.
Wire visibility and opacity are temporary viewing settings.

### Accuracy of the reference figure

The [FreeSurfer fsaverage6 surfaces](../public/cortex/NOTICE.txt) are reference anatomy.
The 3D view fits approximate library positions to the surface outline and keeps the
annotations visible through rotation. A grid is a flat overlay attached at its center.
These are schematic placements. They do not establish contact locations in a patient's MRI.

The two drawings remain available under **Figure**.

- **Legacy** — `brain-template.png` (1770 × 1281 px)
- **New** — `brain-template-v2.png` (3147 × 1903 px)

Pick the figure on Home or change it in the planner. Recheck placement after switching
figures because their anatomical landmarks differ. The plan saves the figure in the
`figure` field of `.ieegmap`. Files without it open as Legacy.

3D and New share the same library and configuration. The two libraries use the native
pixel coordinates of their drawings. Their files live in `public/`.

| | Legacy | New |
| --- | --- | --- |
| Image | `brain-template.png` | `brain-template-v2.png` |
| Quadrants | `brain-regions.json` | `brain-regions-v2.json` |
| Anatomical library | `anatomy-library.csv` | `anatomy-library-v2.csv` |
| Superior–inferior | `superior-inferior-regions.json` | `superior-inferior-regions-v2.json` |

The v2 data files were produced by scaling the legacy coordinates (x × 3147/1770, y × 1903/1281)
and need hand-tuning. the Anatomy Library page has a "Library for" picker that switches the
list, import/export and both click-to-build tools between the two libraries. A library edited in
the browser is kept in IndexedDB and wins over the shipped CSV; use **Reset to shipped** to reload
the CSV after you change it.

## Configuration files (`public/`)

These drive the app without needing a rebuild for content changes (only a redeploy):

- `app-config.json` — welcome-page contact block.
- `brain-regions.json` — quadrant bounding boxes (measured from the shipped
  `brain-template.png`) used to auto-place lateral-medial electrodes from a parsed
  4-letter code (e.g. `LTMI`).
- `superior-inferior-regions.json` — named anchor coordinates (e.g. `LAI`, `RPF`) used
  to auto-place superior-inferior electrodes from an exact name match.
- `anatomy-library.csv` — the seed anatomical target/entry library used by the "By
  Target" add workflow and the the Anatomy Library page page. Fully editable
  in-app (Import/Export CSV or JSON), or edit this file directly before deploying to
  change the shipped default for all users.

## Important limitation — please read

`brain-regions.json`'s auto-placement grid and every coordinate in the seeded
`anatomy-library.csv` are **first-pass approximations**, generated from the general
shape of the supplied line-art template rather than from verified individual
neuroanatomy. They exist to save clicks, not to encode clinical ground truth. The app
deliberately makes every marker draggable and every name/note field editable so a
clinician can correct placement before it's used for anything. Please review and adjust
region/library coordinates for your own template and workflow, and always visually
verify final electrode placement against real imaging — this tool does not import,
register, or reason about MRI/CT data.

## Architecture notes for future extension

The data model (`src/types.ts`) stores `x` and `y` normalized to 0–1 across the full template.
When a point is placed on the 3D surface, its optional `depth` records the coordinate
along the original viewing axis. A null depth pins an annotation to the background.
Rotation changes only the view and leaves the stored points untouched.
