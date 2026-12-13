# fix-ui

Character fix UI (M1b), part A: open a parts folder or a whole sheet, cut the sheet, see the check results. Spec: [specs/M1b-character-fix-ui.md](../../specs/M1b-character-fix-ui.md). Acceptance criteria 1 to 10 are built.

## Start

```
npm install
npm start -- <parts-dir>
npm start -- --sheet <image> <out-dir>
```

`npm start` builds the front end into `dist/` (`vite build`) and then runs `node bin/fix-ui.mjs` with your arguments. After one build you can run `node bin/fix-ui.mjs ...` directly.

Both commands print `http://localhost:5174/` and listen on port 5174 (from the spec). Start takes 5 s or less (a test checks this). Open the URL in a browser.

For front-end work run `npm run dev` (Vite, port 5173, proxies `/api` to 5174).

## What it does

- **Parts folder.** Lists every `*.png` except `*.orig.png`, each with a pass or fail badge. A folder with `parts.json` takes label, box and confidence from it. A folder with only `boxes.json` (for example `lab/chars/fox-parts-v3/parts`) takes the label from the file name. `hair_back` has no detector label, so it is `unknown`.
- **Checks.** The server uses `checks.json` when it is newer than every PNG and lists the same parts. Otherwise it runs the `parts check` rules in memory. Reading writes no file.
- **Failure panel.** One row per failure with rule, message, measured and limit. `edge-touch` also draws a red bar on each run of opaque pixels on the touching edge, and the panel names the edge. The other rules show in the panel only. No overlay is drawn for `mouth-corners` or `iris-centred` yet.
- **Open sheet.** The button takes a PNG or JPEG. The server runs the same detection as `parts detect`. Two checkboxes, both off, set `trimMouthFlicks` and `cleanMouthInterior`. Changing a checkbox detects the sheet again and drops the edits.
- **Cut step.** Each box shows label and confidence. A box under confidence 0.5 shows "check this label". You can relabel (list from `packages/parts/labels.ts`), drop, merge (Shift-click two or more boxes), drag a box or a corner, or type x, y, width and height in whole px.
- **Local access rules.** The server answers only requests whose `Host` is `localhost`, `127.0.0.1` or `[::1]` with its own port, and whose `Origin`, when present, is the same address. A POST must have `Content-Type: application/json`. A web page on another site cannot make the server write files, and DNS rebinding gets 403. This is not authentication: any program on your machine can still call the API. The output folder in a parts-folder session comes from the request and is not limited to a directory (chosen: trusted local use, as with the CLI, which also writes where you point it).
- **Bad `--sheet` file.** The CLI exits with code 1 and names the file when it is not an image. The server reports a start failure on `/api/state` only.
- **Continue.** Writes `parts.json` and one PNG per part, runs `parts check`, and shows the parts list. With no edits the folder equals the output of `parts detect` with the same flags, plus `checks.json`.

## Edit rules

| Edit | Result |
|---|---|
| Relabel | Changes `label` only. |
| Drop | Removes the entry. No PNG is written. |
| Merge | Union box of the pieces. Each piece's own crop pixels are pasted at their sheet positions, in list order. Pixels with alpha 0 leave what is below. Id, label and confidence come from the piece with the most pixels of alpha above 0. The first piece in the list wins a tie. The other pieces are removed. |
| Box edit | Cuts the sheet region x, y, width, height again. The PNG is opaque and equals that region of the sheet, so the magenta background stays in the crop. The edit does not key it out (chosen). The box must be whole px and inside the sheet. |

Unedited entries and PNGs stay byte-identical.

## Chosen values

| Name | Value | Reason |
|---|---|---|
| Port | 5174 | Spec. |
| Sheet upload | JSON with base64 bytes, limit 50 MB | No server framework, no file path from the browser. |
| Output folder | With `--sheet`, the `<out-dir>` argument. After Open sheet in a parts-folder session, a text field. | The spec names no field. |
| Existing output | Continue answers 409 when `<out-dir>` has `parts.json` or a part PNG. The UI asks before it overwrites. After confirmation, only PNGs that the old `parts.json` listed as parts and the new result lacks are deleted. Other PNGs (photos, `*.orig.png`, files in a folder without `parts.json`) stay. | Protects fixed parts and leaves no stale PNG. |
| Overlay rule | Opaque pixel means alpha 128 or more | Same as `opaqueAlpha` in `packages/parts/src/rules.ts`. |
| Test pixel limit | 0.1 % of 1280 x 800 pixels (1024 pixels) | Spec. |
| Update baselines | `UPDATE_SNAPSHOTS=1 npm test` | Chosen. |

## Tests

`npm test` runs offline. It needs no network and no `GEMINI_API_KEY`.

- `test/api.test.ts`: criteria 1 to 10 against the server.
- `test/review-fixes.test.ts`: Host, Origin and Content-Type checks, malformed URLs, a bad `--sheet` file, the preview route, stale PNGs and packaging.
- `test/screenshots.test.ts`: three screenshot states at 1280x800 and UI checks, using Chromium from `@sparticuz/chromium` through `playwright-core`.

Baselines are in `test/screenshots/`. A failing comparison writes the new image to `test/screenshots/__actual__/` (ignored by git). Copies with readable names are in `docs/pr-screenshots/fix-ui-sheet-open/`.

## Not built yet

- Edit tools, save, `.orig.png`, undo and redo (criteria 11 to 17).
- Layout editor and the composed preview (18, 19).
- AI-guided mode and `Redraw` implementations (20 to 22). `server/redraw.ts` holds the interface only.
- Approval and known problems (23 to 30).
- Screenshot states: editing, selection active, AI proposal, Known problems panel, approved with no problems, approved with known problems. Six of the nine in criterion 31 are left.

The side column has an empty dashed slot (`#ai-slot`) for the AI-guided panel and the approval bar.
