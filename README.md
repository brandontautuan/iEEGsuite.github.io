# iEEGsuite

Visualization tools to plan and review human intracranial EEG. Live at https://ieegsuite.github.io/

**For intracranial EEG planning and review. Not intended to replace physician assessment or not approved for clinical use.**

| Tool | What it does | File | Guide |
|---|---|---|---|
| **iEEGmap** (https://ieegsuite.github.io/ieegmap/) | Interactive 2D planning of intracranial EEG electrodes on a brain figure. | `.ieegmap` | [docs/iEEGmap.md](docs/iEEGmap.md) |
| **iEEGreview** (https://ieegsuite.github.io/ieegreview/) | Review results per contact on the patient's T1 and FreeSurfer brain surface (shapes and colors per finding, colour maps and sizes for values such as IED rate). | `.ieegrev` | [docs/iEEGreview.md](docs/iEEGreview.md) |

The welcome page has one section per tool: start new, restore or discard the previous session, or import a saved file. iEEGmap began as sEEGmap: https://seegmap.github.io now forwards to iEEGmap, and the original version stays online at https://seegmap.github.io/legacy/. iEEGmap still opens old `.seegmap` and `.seegplan` files.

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
- Deployment: in the repository settings, Pages > Build and deployment > Source: **GitHub Actions**. Every push to `main` builds and publishes the site.
- The site is built for the domain root (`base: "/"` in `vite.config.ts`). The planner data (brain figures, anatomy library) is in `public/`; contact details on the welcome page are in `public/app-config.json`.

## Author

Serdar Akkol, MD PhD | serdarakkol [a] gmail.com

Created by [Serdar Akkol, MD PhD](https://sakkol.github.io) at Comprehensive Epilepsy Center of Duke University.

Please contact for any questions or feedback!

Build using Anthropic Claude Sonnet 5 and ChatGPT - beware of errors.
