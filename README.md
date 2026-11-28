# scene-review
Interactive prototype

# Scene — React prototype

React rebuild of the Figma file **[Design system] SCENE** (page Hi-fi, fileKey `UJS5yy7eMzrYUu4SDeKBYq`).
The vanilla version in `../prototype/` is the backup and is not touched.

Stack: Vite + React + Motion (transitions) + React Three Fiber (galaxy). Rive comes later.

## Run
    npm install
    npm run dev          # http://localhost:5190  (?frame=review-4 starts at a frame, ?debug logs transitions to window.__flowLog)
    npm run build        # dist/ (dist/page.html is the published artifact page)

## Where things come from
| | |
|---|---|
| `figma/export.js` | exporter run with the Figma MCP `use_figma` tool (hidden layers kept, reactions with transitions and springs) |
| `figma/extract.mjs` | pulls the tagged exports out of a Claude Code session log into `figma/raw/*.json` |
| `figma/build.mjs` | raw exports → `src/data/design.json`, `public/svg/`, `public/img/` |
| `src/figma/Node.tsx` | renders Figma nodes; one `Instance` per component instance, playing the component's own interactions |
| `src/proto/Flow.tsx` | plays the frames' prototype links (Smart animate, Dissolve, Move in/out, Push, After delay, On drag, On click) |
| `src/proto/smart.ts` | Smart animate: layers matched by name path, one Motion animation drives them all |
| `src/proto/easing.ts` | Figma easings → bezier; springs (custom and presets) → physical springs |
| `src/galaxy/` | the galaxy shader in R3F; its zoom follows the frames' `zoomInOut` group |

Built so far: flows "Review saved words" (lockScreen → review-8 … 11) and "Review later" (review-1 … 7), plus review-12 … 15.
