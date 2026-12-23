# fix-ui

Character fix UI (M1b), parts A, B, C1 and C2: open a parts folder or a whole sheet, cut the sheet, see the check results, edit a part and save it. Spec: [specs/M1b-character-fix-ui.md](../../specs/M1b-character-fix-ui.md). Acceptance criteria 1 to 32 are built.

## Start

```
npm install
npm start -- <parts-dir>
npm start -- --sheet <image> <out-dir>
npm start -- --offline <parts-dir>
```

`--offline` makes AI-guided mode use `StubRedraw` (recorded drawings, no network call). Without `--offline`, `GeminiRedraw` is used when `GEMINI_API_KEY` is set and `StubRedraw` when it is not. The panel names the redraw in use.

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

## Edit tools

Select a part in the list. The toolbar and the tool options appear. Ranges and defaults are those of the spec table.

| Tool | Key | Range and default |
|---|---|---|
| Rectangle, Lasso, Wand selection | `R`, `L`, `W` | Wand tolerance 0-255, default 32. Shift adds, Alt subtracts. |
| Paint | `B` | Size 1-64, default 8. Hardness 0-100 %, default 100. Opacity 1-100 %, default 100. |
| Erase | `E` | Same size, hardness and opacity as paint. |
| Bucket fill | `G` | Tolerance 0-255, default 32. 4-connected. |
| Eyedropper | `I` | Sets the paint colour to the RGBA under the cursor. |
| Mirror | `M` | Off by default. Axis: x becomes width - 1 - x. Repeats strokes and fills. |
| View | `V` | Part view by default. The composed view says "no composed preview yet". |
| Reference overlay | button | Off by default. Opacity 0-100 %, default 50. |
| Zoom | field, wheel | 100-3200 %, default fit. Pixel grid at 800 % and above. Pan with Space and drag. |
| Undo, redo | `Ctrl+Z`, `Ctrl+Shift+Z` | 50 steps. The 51st step drops the oldest. |

Other keys: `Ctrl+C`, `Ctrl+V`, `Delete`, `Esc` clears the selection, arrow keys move the selection (or the whole part) by 1 px, Shift by 10 px. `[` and `]` change the brush size by 1 px below 8 and by 4 px from 8 up (chosen). Keys do not reach a number or text field. Click the canvas first.

Selection actions (buttons in the side panel): flip H and V, copy, paste, delete, fill with the paint colour, scale 1-800 %, rotate in whole degrees. Drag inside a selection to move it. With nothing selected they act on the whole part, meaning the box of all pixels with alpha above 0 (chosen). Pixels that leave the image are lost. Paste writes at the original position and selects the pasted pixels (chosen).

### Rules

- **Colour distance (chosen).** The largest absolute difference over the R, G, B and A channels. Wand and bucket join a pixel when its distance to the clicked pixel is at most the tolerance. Tolerance 0 takes one exact colour. Tolerance 255 takes every connected pixel. Wand and bucket use the same function, so they cover the same pixels.
- **Selection limits.** Paint, erase and bucket change only selected pixels. Bucket does not cross out of the selection.
- **Stroke opacity.** A pixel takes the largest brush coverage of one stroke, so opacity does not build up inside one stroke.
- **Exact transforms.** Move, flip, rotate and scale copy pixels. They never blend. Rotation by multiples of 90 degrees and scaling use no interpolation. Other angles use nearest neighbour. The lifted pixels stay lifted until the selection changes or another tool acts, so four 90 degree turns, or two flips, return the exact image.
- **History.** One step per stroke, fill, transform, paste, delete or fill action. A selection change is not a step. Repeated arrow-key moves make one step. Undo and redo restore pixels and the selection of that step. Edits of each part stay in the page while you switch parts. The list marks a part "edited".
- **Reference overlay.** Shows `<part>.orig.png` when it exists, else the part as loaded (chosen).
- **Save.** The Save button sends the PNG to `POST /api/part/:id/save`. The editor writes the PNG itself (`src/edit/png.ts`), because a browser canvas changes the colour of transparent and semi-transparent pixels. The server checks the new image first, then writes `<part>.orig.png` only when it is absent (a copy of the PNG before the first save), then `<part>.png`, then `checks.json`. `checks.json` holds the checks of every part, in the format of `parts check`. It is newer than every PNG. A rejected save changes no file. Limit: 50 million pixels per image (chosen).
- **Test hook.** `window.__fixui` has `state()`, `pixels()` (base64 RGBA) and `screenOf(x, y)`. Tests use it. It changes nothing.

Routes added: `GET /api/part/:id.orig.png` (404 until a save), `GET /api/part/:id/rgba` (exact RGBA, size in `x-width` and `x-height`), `POST /api/part/:id/save` (`{data: base64 PNG}`, answers `{dir, parts}`).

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
| Paint colour default | Opaque black | Spec names none. |
| Save size limit | 50 million pixels | Stops decompression bombs. |
| Undo depth | 50 | Spec. |
| Test pixel limit | 0.1 % of 1280 x 800 pixels (1024 pixels) | Spec. |
| Update baselines | `UPDATE_SNAPSHOTS=1 npm test` | Chosen. |

## Tests

`npm test` runs offline. It needs no network and no `GEMINI_API_KEY`. `test/setup-offline.ts` deletes `GEMINI_API_KEY` and makes `fetch` throw for every host except `127.0.0.1`, `localhost` and `[::1]` (criterion 32). `test/offline.test.ts` checks both.
- `test/approval.test.ts`: criteria 23 to 30 against the server and in Chromium, and `approved.json` read by `packages/animate` `parseApproved`.

- `test/api.test.ts`: criteria 1 to 10 against the server.
- `test/review-fixes.test.ts`: Host, Origin and Content-Type checks, malformed URLs, a bad `--sheet` file, the preview route, stale PNGs and packaging.
- `test/edit.test.ts`: pixel core, criteria 11 to 16, no browser.
- `test/save.test.ts`: save route, criterion 17, compared with the real `parts check`.
- `test/pipeline.test.ts`: layout routes and validation, criteria 18 and 19 with Iki (skipped with a visible reason when Iki is missing) and without Iki, pipeline rules.
- `test/preview-ui.test.ts`: layout editor and preview in Chromium, with and without Iki.
- `test/tools.test.ts`: the tools in Chromium (undo, selection limits, pan, grid, eyedropper, mirror, shortcuts, reference, save).
- `test/screenshots.test.ts`: the screenshot states at 1280x800 and UI checks, using Chromium from `@sparticuz/chromium` through `playwright-core`. `test/global-setup.ts` builds the front end once for all files.

Baselines are in `test/screenshots/`. A failing comparison writes the new image to `test/screenshots/__actual__/` (ignored by git). Copies with readable names are in `docs/pr-screenshots/fix-ui-sheet-open/` and `docs/pr-screenshots/fix-ui-tools/` (editing, selection-active, save-changes-check-before, save-changes-check-after). The `failing-part` baseline was regenerated: a selected part now shows the toolbar and the tool options.

## Layout editor and composed preview

The side panel has a Layout section when the folder has a `layout.json`. It lists every role with number fields `cx`, `cy` and `w` (test ids such as `mouth_inner.w`). `src` is shown and cannot change.

- Where the file is: `<parts>/layout.json`, else `<parts>/../layout.json` (the place of `lab/chars/fox-parts-v3/layout.json`).
- Formats: `{layout: {role: {src, cx, cy, w}}, warnings}` (the output of `parts place`) and a flat `{role: {src, cx, cy, w}}` map.
- Save layout writes only the changed numbers. Shape, key order, indent, `warnings` and the final newline stay.
- Validation (server, HTTP 400): the role exists, `cx`, `cy` and `w` are finite numbers within +-100000 (chosen), `w` > 0, a value that is whole in the file stays whole, `src` equals the file.
- Routes: `GET /api/layout`, `POST /api/layout`, `GET /api/pipeline`, `POST /api/pipeline`, `GET /api/preview.png`.

### After each save

A part save, a layout save and the Update preview button run these steps in order. The response lists each step as `run`, `skipped` (with the reason) or `failed`. The panel shows them under "After-save steps".

| Step | Runs when | Otherwise |
|---|---|---|
| check | always. Writes `checks.json` in the parts folder. | |
| fix (`parts fix`) | `parts.json` exists. Runs on a copy: your part files are not changed. | skipped, no `parts.json` |
| place (`parts place`) | no `layout.json` exists and a `landmarks.json` is in the parts folder or its parent. Writes `<parts>/layout.json`. | skipped. A saved layout is never replaced. |
| compose | a `layout.json` exists and Iki is installed | skipped |
| check-composed | compose ran. Reports `lip-ticks` and `chin-v` with the measured value. | skipped |

Chosen values:
- Compose reads the copy made by fix (or the plain copy), so the preview shows the parts as the pipeline would fix them.
- Work folder: `lab/.fix-ui/run-<random>/` with `parts/` and `layers/`. Iki refuses paths outside its working directory (`lab/`), so the folder must be inside `lab/`. Without Iki it is a system temp folder. The folder is deleted when the server closes. `lab/.gitignore` lists `.fix-ui/`. The parts folder gets no layers.
- Runs never overlap. A call that arrives during a run waits. Calls that arrive while one run waits share that run.
- Compose timeout: 30 s. A compose error marks the step failed, the HTTP status stays 200, the old preview is removed.
- The save request answers after the pipeline ends. Measured save to preview on the fox-parts-v3 copy: about 1.7 s.

Iki missing (no `lab/node_modules/@ikijs/mcp/package.json` or no `lab/lib/iki-tool.mjs`; `lab/setup.sh --pipeline` installs it): check, fix and place still run, compose and check-composed are skipped, `iki.installed` is `false`, the status is 200, and the panel reads "Iki not installed, no composed preview". `AppOptions.ikiRoot` points the server at another lab folder, which tests use for the missing case.

Reused from `packages/animate`: the Iki call (`node lib/iki-tool.mjs compose_layers_from_parts '<json>'` with cwd `lab/`) and the `INVALID:` line rule are copied into `server/iki.ts`. animate's `iki()` is a closure inside its pipeline and throws its own error type, so it is not imported. The `lip-ticks` and `chin-v` checks are `checkComposedDir` and `checkChinVDir` from `packages/parts`. `fixDir` and `placeDir` are called as they are.

Lip ticks and mouth width, measured on a copy of fox-parts-v3: `mouth_inner.w` 200 gives 0 % and 320 gives 7.2 %. The limit is 1 %.

## Not built

- `Redraw` through the real service is untested (see GeminiRedraw).
- The composed rules (`check-composed`) are not part of approval. Only the part failures of `checks.json` can be waived.

The nine screenshot states of criterion 31 are `default`, `sheet-with-boxes`, `failing-part`, `editing`, `selection-active`, `ai-proposal`, `known-problems-panel`, `approved-no-problems` and `approved-known-problems`. The other baselines (`ai-proposal-redraw`, `confirmation`, `layout-editor`, `preview-with-iki`, `preview-without-iki`, `save-changes-check-before`, `save-changes-check-after`) are extra. Readable copies are in `docs/pr-screenshots/fix-ui-approval/`.

## Flaky test found

Test 10 (trim flag) once timed out. Cause: a flag change detects the sheet again, and Continue stayed enabled during that call. On a loaded machine the click reached the server before the new detection finished. The late answer then put the page back in the sheet view, so no part row appeared. Continue is now disabled while detection runs. Test 10b holds the detection answer back and fails without the fix.

## AI-guided mode

The "AI-guided" checkbox in the header replaces the side panel with one card per failure of the selected part.

- **Card.** The rule, the plain-words sentence, measured and limit, the proposal, a before and after picture, and the buttons Accept, Reject and Edit. All sentences come from one table, `packages/parts/src/redraw/rules-text.ts`. It also holds the "what you will see" sentence per rule code for the approval step (PR C2).
- **Pixel fix.** A rule in the `parts fix` table (`mouth-corners` on `mouth_keyed`: `trim-mouth-flicks`, `interior-no-outline` on `mouth_interior`: `clean-mouth-interior`) gets that fix. The after picture is the real result of `fixPart`, computed in memory on the file as saved. It is shown at once and costs nothing. Edit shows the fix parameter `scale`, 1 to 4 (chosen), default 1.
- **Redraw.** `outline-closed`, `mouth-green-flat` and `edge-touch` (and a rule with a redraw sentence on a part with no pixel fix) get a redraw prompt from `packages/parts/src/redraw/prompts.ts`: magenta background `#FF00FF`, wide margins, nothing on the border, bottom-right corner empty, no text, and part-specific lines. The call happens only when you press "Draw it". Edit shows the prompt as editable text. The text in the box is what `Redraw.redraw(partId, prompt, referencePath)` receives. The returned picture is cut from its background with the `parts detect` code, then checked with the `parts check` rules, and the card shows pass or fail.
- **No proposal.** `iris-centred` has none. The card says to use the edit tools.
- **Reference image.** `--reference` is not a flag. The server uses `reference.png` or `reference.jpg` in the parts folder, else the sheet of `--sheet`, else the part itself.
- **Accept** writes the part through the save path of the editor: check, `<part>.orig.png` once, the PNG, `checks.json`, then the after-save pipeline. **Reject** sends nothing and changes no file. A preview writes no file either. Preview results are kept in the server for Accept, at most 20 (chosen), and each is used once.
- **Routes.** `GET /api/proposals?part=<id>`, `POST /api/proposal/preview` (`{part, rule, params | prompt}`), `POST /api/proposal/accept` (`{id}`). POST routes keep the Host, Origin and Content-Type checks.
- **Approval bar.** `#approval-bar` in `#ai-slot` holds the approval (next section).

### GeminiRedraw

`packages/parts/src/redraw/gemini.ts` calls the Gemini `generateContent` REST endpoint with the prompt and the reference image. The model name `gemini-2.5-flash-image` is chosen. **It is untested against the real service.** The sandbox blocks the API, so the request and response shapes follow the public documentation only. Tests mock `fetch` and check the request, the missing-key error and that the key is in no error text.

The key is read from `GEMINI_API_KEY` at the moment of each call. It goes in the `x-goog-api-key` header only. It is not logged, not stored and not in error text. Without the key the call fails with "GEMINI_API_KEY is not set".

Cost, from [docs/decisions.md](../../docs/decisions.md): about US$0.04 per image (unverified). A character needs 15 to 25 images, so US$0.60 to US$1.00. Set a billing budget alert on the API account.

### StubRedraw

Returns `packages/parts/test/recorded/<part>.png` (`body.png`, `mouth_keyed.png`, copies of `assets/image_d18bf56b.png` and `assets/image_44c08d26.png`) and keeps every call it received in `calls`. A part with no recording fails with "offline mode has no recorded drawing for <part>".

## Approval and known problems

The approval bar sits under the side panel, also in AI-guided mode.

1. With failures, the **Known problems** panel lists each failure: part, rule, measured, limit, the plain sentence, the "What you will see" sentence (both from `packages/parts/src/redraw/rules-text.ts`) and a reason box.
2. **Approve** stays disabled until every failure has a reason that is not blank after trim. A failure that is fixed leaves the list. The button reads "Approve", "Approve with 1 known problem" or "Approve with N known problems".
3. With N > 0 the button opens a confirmation with N rows and the buttons "Approve with N known problems" and "Go back". Go back writes nothing. With N = 0 the button writes at once.
4. The server writes `approved.json` in the parts folder (name chosen) through a temp file and a rename. After that, the parts list rows and the composed preview panel show a "known problem" marker for each waived part. The tooltip is the reason. A part with 2 waivers shows one "rule: reason" line each. The markers are read from `approved.json`, so a reload keeps them.
5. Any part save (editor or AI Accept), a layout save, or Continue on the folder deletes `approved.json`. The markers go with it.

Routes: `GET /api/approval` returns `{approved, failures}`. `POST /api/approve` takes `{reasons: {"<part>/<rule>": "text"}}` and answers 400 when a failure has no reason.

```json
{
  "approvedAt": "2026-01-01T12:00:00.000Z",
  "parts": { "body.png": "<sha256 of the PNG bytes>", "brow.png": "..." },
  "layout": "<sha256 of layout.json, or null when the character has none>",
  "waived": [
    { "part": "body", "rule": "edge-touch", "measured": 285, "limit": 0, "reason": "The film shows the body from the chest up.", "waivedAt": "2026-01-01T12:00:00.000Z" }
  ]
}
```

`waived[].part` is the part id (`body`), the same name `animate` takes from `checks.json`. `waived` is `[]` when no failure remains. Pass the file to the film run: `animate <sheet> --approved <parts-dir>/approved.json`. `animate` lists each waiver in its report and marks the matching problem. `test/approval.test.ts` feeds the written file to `parseApproved` of `packages/animate`.
