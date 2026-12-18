# iEEGsuite

Visualization tools to plan and review human intracranial EEG. Live at https://ieegsuite.github.io/

**For intracranial EEG planning and review. Not intended to replace physician assessment or not approved for clinical use.**

| Tool | What it does | File | Guide |
|---|---|---|---|
| **iEEGmap** (https://ieegsuite.github.io/ieegmap/) | Plan intracranial EEG electrodes on a rotatable 3D brain or a 2D figure. | `.ieegmap` | [docs/iEEGmap.md](docs/iEEGmap.md) |
| **iEEGreview** (https://ieegsuite.github.io/ieegreview/) | Review results per contact on the patient's T1 and FreeSurfer brain surface (shapes and colors per finding, colour maps and sizes for values such as IED rate). | `.ieegrev` | [docs/iEEGreview.md](docs/iEEGreview.md) |

The welcome page has one section per tool: start new, restore or discard the previous session, or import a saved file. iEEGmap began as sEEGmap: https://seegmap.github.io now forwards to iEEGmap, and the original version stays online at https://seegmap.github.io/legacy/. iEEGmap still opens old `.seegmap` and `.seegplan` files.

## 3D planner preview

![Two simulated electrodes and a sketched area on a translucent reference brain](docs/examples/ieegmap-3d.png)

To try this example, run `npm ci` and `npm run dev` in this checkout. Open the local URL and import [the synthetic plan](docs/examples/LFPS-LFPM.ieegmap) in iEEGmap. Drag **Brain opacity** left to reveal the wires, click a brain to enlarge it, drag to rotate and scroll to zoom. Choose **Current angle** to put that view first in a PDF or PowerPoint. The example uses a reference brain and illustrative paths.

For a wire without an anatomical preset, choose **+ Add Electrode → General marker**. Drag [**Model length**](docs/examples/marker-length.png) to move the X along the wire while the entry stays fixed. The length is an estimate on the reference brain.

## Privacy
Everything runs in your browser; plans, T1 images and results are never uploaded. Sessions are kept in this browser (IndexedDB) until you discard them or clear the site data. Fonts and libraries are bundled, so the pages make no third-party requests. iEEGreview scrubs identifying T1 header fields and file names and removes the face from the T1 on load; see its guide for limits (defacing is not a guarantee of anonymity).

## Repository layout
```
index.html, src/welcome.tsx   welcome page (https://ieegsuite.github.io/)
ieegmap/index.html, src/      iEEGmap planner (React, TypeScript, Vite) at /ieegmap/
public/ieegreview/            iEEGreview (plain JavaScript, copied as-is) at /ieegreview/
public/review/, public/plan/  redirects from the earlier addresses
docs/                         guides for each tool
.github/workflows             builds and deploys to GitHub Pages
```

## Develop and deploy
- `npm install`, then `npm run dev` for a local server, `npm run build` for the site in `dist/`.
- `npm test` checks the planner geometry and library. `npm run test:e2e` runs synthetic plans in a fresh headless Chrome profile. It checks placement, interrupted edits, reloads, failed saves and imports, and inspects the slides, images, labels and tables in downloaded PowerPoints. Set `CHROMIUM_PATH` to use another Chromium executable.
- The browser suite starts Vite by default. To check a build after `npm run build` and `npm run preview`, use `PLANNER_TEST_URL=http://localhost:4173/ npm run test:e2e` with the actual local preview port.
- To run the same suite in WebKit, install it once with `npx playwright-core install webkit`, then run `PLANNER_BROWSER=webkit npm run test:e2e`.
- Deployment: in the repository settings, Pages > Build and deployment > Source: **GitHub Actions**. Every push to `main` builds and publishes the site.
- The site is built for the domain root (`base: "/"` in `vite.config.ts`). The planner data (brain figures, anatomy library) is in `public/`; contact details on the welcome page are in `public/app-config.json`.

## Author

Serdar Akkol, MD PhD | serdarakkol [a] gmail.com

Created by [Serdar Akkol, MD PhD](https://sakkol.github.io) at Comprehensive Epilepsy Center of Duke University.

Please contact for any questions or feedback!

Build using Anthropic Claude Sonnet 5 and ChatGPT - beware of errors.
