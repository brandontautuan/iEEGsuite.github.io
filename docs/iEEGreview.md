# iEEGreview

Review intracranial EEG results per contact on the patient's T1. **For intracranial EEG planning and review. Not intended to replace physician assessment or not approved for clinical use.**

## Quick start

1. Open iEEGreview from the iEEGsuite welcome page (New Review) (Chrome, Edge or Firefox).
2. Drop your files on the import box at the top, or click it to choose files. You can drop or choose several at once, in any order: they are loaded as session, T1, contacts, brain surfaces, then tables. A table dropped on its own needs the contacts to be loaded already. File type is detected from the content, not the name.
   - the **T1** (`.nii`, `.nii.gz` or FreeSurfer `.mgz`)
   - the **contacts**: the spreadsheet (`.csv`) exported from Curry (recommended), or a `.pom`
   - the **brain surfaces** from FreeSurfer: `lh.pial` and `rh.pial` (both at once is fine), optional
   - a **property table** and/or a **table of values** such as IED rate or HFA strength (`.xlsx` or `.csv`), optional
   - or a saved **session** (`.ieegrev`)
3. With a T1 and contacts loaded, the file panel closes and the viewer focuses on the first visible contact in table order or the selection saved in your session. Use **Files & session** to reopen the panel. The **Export PowerPoint** button stays in the header.

For a scan and a coordinate list, drop the T1 and a CSV or XLSX table together. The coordinates must already be in the T1 coordinate system in millimeters. iEEGreview does not align CT scans or detect contacts. Here is an example with fictional coordinates.

```csv
Name,X,Y,Z
LA1,-12,-16,0
LA2,-22,-16,0
```

You can use **Label** or **Contact** in place of **Name**, or supply separate **Electrode** and **Contact** columns. Use unique names and enter all three coordinates. The viewer rejects duplicate names and incomplete coordinates when creating contacts from a table.

## Input files

**T1 (NIfTI or MGZ).** NIfTI-1, little-endian, `.nii` or `.nii.gz`; or FreeSurfer `.mgz` / `.mgh` (first frame only), for example `T1.mgz` or the skull-stripped `brainmask.mgz`. DICOM is not read: convert it first (for example with dcm2niix). Identifying header fields and the face are removed on load, which takes about 10 to 20 seconds (see *Defacing*).

**Contacts (Curry spreadsheet, recommended).** Export the contacts from Curry as a spreadsheet (`.csv` with the columns `Label`, `x [mm]`, `y [mm]`, `z [mm]`). The columns `nx`, `ny`, `nz` and `Strength` are ignored. Any other column, for example locations, is read like a column of the property table (see below).
- Use this rather than the POM alone. Curry normally writes the POM in its PAN frame, which is set by the patient's nasion and preauricular landmarks. The transform to the T1 is different for every patient and is not stored in the POM, so no fixed conversion exists.
- If contacts are already loaded (for example from the POM), the spreadsheet replaces their coordinates, keeps their properties and resets the flip boxes. It is refused if a loaded contact is missing from it. A POM loaded after it is ignored.
- Checked on one patient whose T1 has `c_ras = 0`, where scanner RAS and tkrRAS are the same. For other FreeSurfer volumes, compare a few contacts with Curry and tick the tkrRAS box (below) if they are shifted.

**Contacts (Curry POM).** Only the contact labels and XYZ coordinates are read; everything else in the file is discarded.
- A label such as `LFAM3` is split into electrode `LFAM` and contact number `3`.
- POM coordinates are used as they are, without a PAN conversion; the page warns about this.
- Coordinates of all contact files are treated as being in the T1's own coordinate space (millimetres, as in the NIfTI header). For MGZ this is scanner RAS, **not** FreeSurfer surface (tkrRAS) coordinates: if your contacts are in tkrRAS, tick **Contacts are in FreeSurfer surface coordinates (tkrRAS)** under *Display*. This needs the FreeSurfer-conformed volume from the same subject (`T1.mgz`, `orig.mgz` or `brainmask.mgz`, or a NIfTI converted from one without reslicing); the page warns if the loaded T1 does not look conformed. The setting is saved in sessions and is switched off by *Unload data*. With it on, the xlsx exports contain the converted scanner RAS coordinates, so leave it off when importing such a table again. If contacts look misplaced, use the **Flip coordinates** boxes under *Display*. The page warns when an electrode's L/R letter disagrees with its side, and when contacts fall outside the T1.
- For depth electrodes, contact 1 is assumed to be the deepest.

**Brain surfaces (FreeSurfer).** `lh.pial` and `rh.pial` from the subject's `surf` folder (FreeSurfer's own binary surface format). The side is taken from the coordinates, not the file name; loading another surface of the same side replaces it. Other surfaces of the same subject (`white`, `smoothwm`) load the same way; spherical surfaces (`sphere`, `sphere.reg`) are refused. Inflated surfaces load but do not match the contacts.
- FreeSurfer surfaces are in surface coordinates (tkrRAS). They are moved to scanner RAS, the space of the contacts and the T1, with the `c_ras` that FreeSurfer stores at the end of the surface file. If the file has none, the loaded FreeSurfer-conformed T1 (`T1.mgz`, `orig.mgz`, `brainmask.mgz`) is used instead, and if there is none either, the surface stays in tkrRAS and the page warns.
- If **Contacts are in FreeSurfer surface coordinates (tkrRAS)** is ticked and no T1 is loaded, the surfaces also stay in tkrRAS, so both still match.
- The page warns if more than half of the contacts lie over 15 mm outside the surface (for example surfaces of another patient).
- Only the points and triangles are kept: the line "created by (user) on (date)" at the start of the file and the footer (file names, command lines) are dropped.
- About 6 MB per hemisphere for a usual pial surface; loading takes about a second.

**Property table.** The first sheet is used. One row per contact.

| Name | SOZ | IZ | Language | Motor | Location |
|---|---|---|---|---|---|
| LFAM1 | yes | no | | no | Amygdala |
| LFAM2 | yes | yes | no | | Amygdala |

- `Name` must match the contact labels (not case-sensitive).
- Values: `yes`/`no` (also `y`/`n`, `1`/`0`, `true`/`false`). Blank means unknown.
- **Tick boxes or free text:** a column that holds only these values becomes tick boxes. A new column with anything else (for example locations) becomes a free-text column. An existing tick-box property (such as SOZ) stays one if the column has any yes/no or contacts already have values for it; other values in it are left blank and reported.
- **Values:** a column of numbers that are not all 0 or 1 (for example `IED rate` 0.5, 3.2, 12) becomes a **value** instead of a property: shown by colour and size in *Values* mode (see *Values and legend*). `NaN`, `NA`, `n/a` and blank cells mean no value. Columns of only 0 and 1 stay tick boxes. Loading a value with an existing name replaces all its numbers. This also applies to extra number columns in the Curry spreadsheet (before version 3 they became free text).
- **Empty columns are skipped:** they create no property and do not clear values that contacts already have. Columns without a header are skipped too; the page says so if they hold values.
- Do not put patient identifiers in free-text columns: the text is saved in sessions and exported.
- Columns called Name, Contact, Electrode, X, Y, Z are not treated as properties. Any other column becomes a property or a free-text column.
- Contacts without a row, and rows without a contact, are reported after import.
- *Export unlabeled coordinates xlsx* downloads a table with every contact's name and X, Y, Z and empty property columns, ready to fill in.
- **The table can also supply the coordinates.** If you load a table with a Name column (or Electrode and Contact columns) and X, Y, Z columns before any contacts are loaded, the contacts are created from it, so one xlsx can hold both coordinates and properties. If contacts are already loaded, only the properties are matched by name.

## Defacing

Every T1 is defaced when you load it, before it is shown or stored.

- **How:** the T1 is matched to the MNI152 head template with niimath, in your browser. The template's face mask is then applied on the T1's own grid: voxels outside the mask are set to the darkest value of the image. All other voxels keep their exact values, and the T1 is not resampled.
- **What is removed:** the face below the forehead (nose, mouth, most of the eyes), the outer parts of the ears and the lowest part of the scan (neck). **What stays:** the forehead, the rest of the ears and the head shape. Defacing lowers the risk of recognition but does not guarantee anonymity. Look through the T1 planes before you share anything.
- **Contact check:** the page names contacts that lie in the removed region, or within 5 mm of it. This works in whichever order you load the T1 and the contacts.
- **If it fails:** when the T1 cannot be matched reliably to the template, it is not loaded and a message says so. Contacts and tables still load.
- **View only:** *Display* → *Load the next T1 without defacing* skips defacing for one T1, for example after a failed match or when contacts lie in the removed region. A warning stays on the page, and that T1 is never written to session files or browser storage.
- **Sessions from version 1:** the face is removed when you open one. Copies in this browser are replaced by the defaced one once opened; saved sessions you have not opened yet are marked in the list. Session files on your disk are not changed: export them again and delete the old ones.
- **Tested on:** three public T1s, plus altered copies of one of them (other data types, 4D, MGZ, a 25 degree tilt, an approximate skull-strip). Not tested on large resections, contrast-enhanced T1s or children.

## Using the page

**Views** (tabs above the images)
- Choose a contact by name above the images or use the arrows to step through the current electrode in contact number order. The coordinates follow the crosshair in millimeters. After moving it, choose **Recenter** to return to the selected contact. **View controls** opens brightness and contrast settings and the controls for the 3D view.
- With a T1 loaded, three linked close-ups beside the 3D view show the axial, coronal and sagittal planes through the crosshair. Click a marker in any close-up or T1 plane to select it across views. Shift-click to position the crosshair freely, even over a marker.
- *3D electrodes:* drag to rotate, scroll to zoom, click a contact to select it. Depth electrodes are drawn with a shaft line. *Rotate left/right* turns the view by 30 degrees, *Tilt* raises or lowers the viewpoint, *Roll* turns the image around the axis you are looking along (30 degrees per click; Shift+drag does the same), and *Preset view* jumps to the left side, right side, front, back, top or bottom. The letters in the lower-left corner (R, L, A, P, S, I = right, left, anterior, posterior, superior, inferior) show the current orientation. The initial view looks down from the front left. A green ring and a name label identify the selected contact.
- *T1 slices in the 3D view:* **T1 slices** is ticked automatically whenever a T1 is loaded (untick it to hide them). It shows axial, coronal and sagittal slices together with the electrodes. Each slice has a show/hide box and a slider; the position is in the T1's millimetre coordinates. Contacts and shafts behind a visible slice are faded but can still be clicked; contacts within 1.5 mm of a slice count as on it. The slices share their position with the *T1 planes* crosshair, so selecting a contact moves the slices through it. Dark air around the head is transparent so it does not cover the other slices (this follows the *T1 brightness/contrast* setting). Switching the slices on changes the zoom to fit the T1. The slices show the defaced T1, as the T1 planes do.
- *Electrode names in 3D* is below the slice rows and is on by default.
- *T1 brightness/contrast:* two sliders under the view buttons (low and high end of the grey scale), shown when a T1 is loaded. They apply to all views and the exports.
- *Selected contact:* its edge turns green and thicker (15% of the marker's diameter, at least about 1 pixel). The green edge is drawn inside the marker, so the marker keeps its size and the T1 around it stays visible.
- *T1 planes:* axial, coronal and sagittal slices. Click to move the crosshair, scroll to change slice, Ctrl + scroll (Cmd on a Mac) to zoom. Contacts near the slice are drawn fully, nearby ones faintly. Display is radiological (R on the left) by default; this can be changed under *Display*.
- *Along electrode:* for the selected depth electrode, two slices that contain the electrode axis and one slice across it at the selected contact. Use the arrows to walk along the electrode. The axis is a straight-line fit through the contacts; the deviation is shown. Scroll over a slice to move it in 1 mm steps (selecting a contact puts the slices back), and Ctrl + scroll to zoom.
- *Zoom in both slice views:* up to 12 times, around the pointer. The three slices of a view zoom together, and selecting a contact centres the zoomed view on it. *T1 planes* zooms out to the whole image; *Along electrode* starts close to the electrode and also zooms out to the whole head (5 times wider).

**Electrode table (right side)**
- Each electrode is a row, in alphabetical order (numbers in names are sorted by value, so LA2 comes before LA10). Click the triangle to open it and see its contacts; *Show all contacts / Collapse all electrodes* does this for every electrode.
- *Depth / Subdural:* chosen automatically from how straight the contacts are. Change it if the guess is wrong. Subdural electrodes have no shaft line and no *Along electrode* view.
- *Show in views:* hides or shows that electrode in all views.
- Tick a property box to mark it present for a contact. Unticking undoes the tick: the contact goes back to blank, or to "no" if a table had said "no". An unticked box therefore means blank or "no"; "no" comes only from an imported table.
- Click a contact row to select it.
- Drag the thin bar between the images and the table to change the table width.
- *Brain surface* (next to *T1 slices*): shown automatically when a surface is loaded. *Left* and *Right* show or hide each hemisphere; *Opacity* (10 to 100%, default 40%) and the colour box set its look, and *Default* sets both back. The front of the surface is drawn over the T1 slices and the electrodes behind it, and parts of the T1 slices in front of it hide it. Contacts and shafts more than 2 mm behind the surface are faded (more so at higher opacity) and can still be clicked. Opacity and colour are kept in this browser. The surface needs WebGL 2 (all current browsers); the page says so if it is not available. It is not drawn in the PowerPoint or PNG exports.

**Properties or Values** (switch above the view tabs)
- *Properties* (default): markers show the tick-box properties, as described below.
- *Values*: markers show the numbers loaded from a table of values, in all three views. The electrode table on the right then lists the values (read-only) instead of the tick boxes. Loading a table with values switches to *Values*.

**Values and legend** (the legend drop-down in *Values* mode)
- *Colour by* and *Size by* choose which value sets the marker colour and which sets its size (the same value can do both, or either can be *None*).
- *Colour map:* viridis, plasma, inferno, magma, cividis, batlow, lajolla, hawaii, bilbao. When the colour value has numbers below 0, the diverging maps vik, roma and berlin are offered as well; they are centred at 0. *Reverse* flips the map.
- *Range:* *auto* runs from the lowest to the highest value of the loaded contacts; untick it to type the ends (for a diverging map, one limit on both sides of 0). Values outside the range get the end colour or size. The colour bar shows the range.
- *Size:* from 0.5 times (lowest) to 2 times (highest) the normal marker; the size key shows three examples.
- Contacts without the colour value are hollow grey rings; contacts without the size value are drawn at the smallest size. Without a colour value chosen, markers are grey.
- *Loaded values* lists each value with its number of contacts and its range; ✕ removes it from all contacts.
- The value names come from the column headers; to rename one, change the header and load the table again.

**Properties and legend** (drop-down above the table)
- Click a name to rename it (in the legend or in the table header). Drag the ⠿ handle to reorder.
- Untick a property to hide its column and its marker.
- Every tick-box property is marked either by a **colour** or by a **shape** (choose with the *Colour / Shape* menu), and each can also have a **size** (normal, large = 1.5 times, small = 0.7 times). Shapes: circle, square, triangle, diamond. Defaults: SOZ red, IZ blue, Language square, Motor triangle. Settings and sessions saved before version 2.4.3 are converted: the old default properties get the new defaults, other properties keep their shape if it is not a circle, otherwise their colour.
- A contact is drawn with the shape of its first shape property that is not a circle (a second such property shows as a small grey badge), filled with the colours of all its colour properties (two or more colours are split; grey if none), and at the size of its first property with a size other than normal. Contacts with no data are grey circles of normal size.
- **Marker size is in millimetres** (2 mm across at 1×, the length of a common sEEG contact; markers are round, so this is larger than the real contact's 0.8 mm or so width), the same in the 3D view, the T1 planes and the Along electrode view, so markers grow and shrink with zoom like the anatomy. In whole-head views they are kept at least 2 pixels wide. The white edge is 10% of the marker's diameter, so it grows and shrinks with the marker. *Contact size* in *Display* scales all markers from 0.5× to 3× (the exports too); *Default* or a double-click on the slider sets it back to 1×. It is kept in this browser.
- *Add property* creates a new column of tick boxes, marked by colour at first. Choose colour or shape, and the size, in the legend.
- *Add text column* creates a free-text column, for example for location names. Clicking into a cell also selects that contact, and Enter goes to the next open row. Text columns have no marker in the images. They can be renamed, reordered, hidden and removed like properties, and are kept in sessions and in the xlsx export.

## Saving and exporting

- **Session name:** the field at the top of *Session and export*. It is saved with the session and names the downloads: `<name>.ieegrev`, `<name>.xlsx` and `<name>_unlabeled_coordinates.xlsx`, with spaces and characters that are not allowed in file names replaced by `_`. Without a name, the downloads get generic names. Do not enter patient identifiers.
- **Export .ieegrev file:** one `.ieegrev` file (a zip) with the T1, contacts, brain surfaces, properties, values and display settings (about 8 to 9 MB more with both full-resolution surfaces). Drop it on the page to restore everything.
- **Save in browser:** keeps a session in this browser (IndexedDB, defaced T1 only), listed under *Saved browser sessions* with its name. Changing the name later does not rename sessions already saved.
- **Export iEEGrev.xlsx:** one row per contact with all properties, then one column per value (blank where a contact has none). It can be imported again: the value columns become values again.
- **The PowerPoint and PNG exports** show the properties, as before: not the values and not the brain surface, whichever mode is shown on the page.
- **Export PowerPoint** creates a 16:9 deck (`<session name>_T1.pptx`, or `iEEGrev_T1.pptx`) of all electrodes, including hidden ones. Both PowerPoint and PNG exports require a defaced T1 and contacts. Large sessions may take a minute to export.
  - *Legend:* the marker of every shown tick-box property, and grey for none. Text columns are left out.
  - *Contact locations:* if there is a text column called Location (any capitalisation), one slide with a table of all locations: electrodes in rows, contact numbers in columns, black where an electrode has no contact with that number.
  - *One slide per electrode:* the lowest-numbered contact on the left and the highest-numbered contact on the right, each labeled by name. A single contact appears in the center. Each grid shows four images including axial, coronal and sagittal close-ups centred on the contact, and a 3D view from the lateral, anterior and superior side (45 degrees forward and 45 degrees up, from the left for a left-hemisphere electrode and from the right for a right one) (side from the electrode's position relative to the T1 centre).
  - *One slide per contact:* the same 2×2 grid, titled with the contact name and its Location if there is one, with the contact's property values beside it (nothing when it has none).
  - *One slide per depth electrode:* the three *Along electrode* pictures, titled "T1 planes along the electrode shaft", with the cross-section at the deepest contact.
  - The close-ups use the current *T1 planes* zoom (a 60 mm frame if it is not zoomed in), brightness/contrast and orientation. The *Along electrode* pictures use that view's zoom; the 3D views use the current 3D zoom, T1 slices and name settings. Your view and selection are put back afterwards.
- **Export PNG:** the same slides as PNG pictures (2000 × 1125 px, white, with their titles) in one zip (`<session name>_T1_png.zip`, or `iEEGrev_T1_png.zip`): `00_legend.png`, `electrodes/` (one picture per electrode, deepest contact on the left and most superficial on the right), `contacts/` (one 2×2 picture per contact, all in one folder) and `along/` (one 1×3 picture per depth electrode). Files are numbered in deck order. The contact locations table is not included.
- **Automatic working copy:** your current T1, contacts, surfaces, ticks, values and session name are kept in this browser, so refreshing the page restores them. Your property names, shapes, colours and order are kept as well.
- **Unload data:** removes the T1, contacts, surfaces, values and session name from the page and deletes the automatic working copy. Properties and sessions you saved yourself are kept.
- **Clear cache:** deletes everything stored in this browser (working copy, saved sessions, custom properties, display settings, panel width), resets the properties to their defaults and unloads the page, after a confirmation.

## Privacy

- Everything runs in the browser. After the page has loaded, including the defacing files (about 1.6 MB), it makes no network requests. A Content-Security-Policy tag blocks requests to any other site, also from the defacing worker. All libraries are included in `vendor/` (no CDN).
- Names of the files you load are never read, shown or stored. Downloads use generic names, or the session name if you typed one.
- T1 header fields that can hold identifiers are cleared on load (data type string, database name, description, auxiliary file, intent name) and header extensions are dropped. MGZ files are converted to a clean NIfTI in memory: only the image and its geometry are kept, and the footer (which can hold command lines and file paths) is dropped. Sessions store this NIfTI.
- FreeSurfer surfaces are reduced to points, triangles and the numeric `c_ras`: the user name and date in the header and the footer (file paths, command lines) are dropped.
- The POM is reduced to contact labels and coordinates. From the Curry spreadsheet, normals and strength are dropped and any extra columns you added are kept.
- Free text and the session name are stored exactly as typed or imported; the page cannot check them for identifiers.
- Browser storage holds only scrubbed data (apart from free text and the session name, see above): the automatic working copy, saved sessions, display settings and panel width.
- The face is removed from the T1 on load (see *Defacing*). Session files, browser-saved sessions and the automatic working copy contain only the defaced T1. They also hold the matrix that matches the T1 to the template, which the contact check needs; it does not describe the face.
- Files and browser sessions saved with version 1 still contain the face until you open them here (see *Defacing*).
- The page cannot control your operating system's recent-files list, the file picker's last folder, or browser crash recovery.

## Known limitations

- Defacing is not a guarantee of anonymity, and it can fail on unusual anatomy or scans (see *Defacing*).
- NIfTI-1 little-endian and FreeSurfer MGZ/MGH only; no DICOM.
- The page cannot verify that contact coordinates are in T1 space beyond the warnings above. POM coordinates usually are not: load the Curry spreadsheet.
- Drag-and-drop reordering and resizing may not work on touch screens.
- The brain surface comes from FreeSurfer: the page does not reconstruct one from the T1.
- MATLAB `.mat` files are not read yet: save the values as `.csv` (for example with `writetable`).
- On computers without graphics acceleration the 3D view with a full-resolution surface can be slow to rotate.
- Supported browsers: current Chrome, Edge and Firefox.

## Planned

- **Brain surface from the T1 in the browser** (instead of FreeSurfer): not decided.
- **Values from MATLAB `.mat` files.**
- **Cylindrical contacts:** draw each depth contact as a small cylinder (about 0.8 mm wide and 2 mm long) lying along the fitted electrode axis, instead of a round marker, for a view closer to the real contact. In the T1 planes it would show as a rectangle or an ellipse, depending on the angle between the plane and the shaft.

## Third-party code

- niimath (BSD-2-Clause and Apache-2.0) for matching the T1 to the template; the MNI152 template and face mask come from niivue/deface (BSD-2-Clause). Sources and versions are in `public/ieegreview/vendor/niimath/README.txt`.
- Colour maps from master_ColorMaps (MIT): matplotlib maps and Crameri's Scientific colour maps 6.0 (Crameri, F. (2018), doi:10.5281/zenodo.1243862). Details in `public/ieegreview/vendor/LICENSE-colormaps.txt`.
- fflate (MIT) for zip files.
- SheetJS Community Edition 0.18.5 (Apache-2.0) for xlsx and csv.
- PptxGenJS 3.12.0 (MIT) for the PowerPoint export; the source-map comment at its end was removed. Licenses are in `public/ieegreview/vendor/`.
