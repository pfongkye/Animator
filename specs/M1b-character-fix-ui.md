# M1b: Character fix UI

Stage 2, step 6. See [docs/plan.md](../docs/plan.md). Depends on [M1-part-checks.md](M1-part-checks.md), [M1-part-fixes.md](M1-part-fixes.md) and [M1-placement.md](M1-placement.md).

## Problem

Rounds 3-8 in [lab/FINDINGS.md](../lab/FINDINGS.md) needed human judgement on every character:

- Hand edits to part art: the jaw patch (round 3) and the hand-drawn lip set (round 3b).
- Choices between fix options: mouth width A/B/C, iris placement, the 0.7 head-to-body ratio, a boxy or a pointed tuft.
- Gemini redraw prompts written and pasted by hand.

The CLI already writes machine-readable results: `checks.json` (`{rule, message, measured, limit}` per failure), `fixes.json`, `layout.json`, and `parts check-composed` output (`lip-ticks`, `chin-v`). Nothing lets a novice see these on the image and act on them.

## Scope

A local web app. Package: `packages/fix-ui`.

Chosen stack:

- TypeScript, Vite for the front end, no UI framework, HTML canvas for editing.
- A Node `http` server as the backend, port 5174. No server framework.
- Playwright for screenshot tests.

Behaviour:

- **Open.** Two entry points.
  - **Parts folder.** `fix-ui <parts-dir>` serves the app and reads the folder (`*.png`, `boxes.json`, `checks.json`, `fixes.json`, `layout.json`). It lists every part with a pass or fail badge.
  - **Whole sheet.** The Open sheet button takes a PNG or JPEG sheet. The backend runs `parts detect <sheet> <out-dir>` on it and the UI shows the cut step below. Two checkboxes, both off by default (chosen), pass `--trim-mouth-flicks` and `--clean-mouth-interior`. `fix-ui --sheet <image> <out-dir>` does the same from the command line.
- **Cut step (whole sheet).** The sheet is drawn with one box per detected part. Each box shows its label and confidence. The novice can:
  - **Relabel.** Pick a label from the list in `packages/parts/labels.ts`: `face`, `hair_front`, `eyewhite`, `iris`, `brow`, `nose`, `mouth_keyed`, `mouth_interior`, `body`, `unknown`. A box under confidence 0.5 is marked "check this label".
  - **Drop.** Remove a part, for example the closed-mouth reference line of sheet 2, which detection returns as `unknown`. Its crop is not written.
  - **Merge.** Select two or more boxes and merge them. The new part has the union box, the pixels of all merged pieces and the label of the largest piece (chosen).
  - **Adjust a box.** Drag a handle or type x, y, width and height in whole px. The crop is cut again from the sheet.
  - **Continue.** Writes the parts folder (`parts.json`, one PNG per part) and runs `parts check`. The UI then shows the parts list.
- **Show checks.** A selected part shows its failures in a side panel, one row per `{rule, message, measured, limit}`. A rule with a location is drawn on the part as an overlay: `edge-touch` marks the touching edge, `mouth-corners` the corner strips, `iris-centred` the offset. A rule without a location shows in the panel only.
- **Edit tools.** See the table below. Undo and redo with a history of 50 steps (chosen). A selection change is not a history step. Save writes the PNG back to the parts folder. The original is kept once as `<part>.orig.png`.
- **Layout editor.** Number fields for every `layout.json` value (for example `mouth_inner.w`). Save writes `layout.json`.
- **After each save** the backend runs, in order: `parts check`, `parts fix`, `parts place`, then Iki compose, then `parts check-composed`. The UI updates `checks.json` results, shows the composed preview and shows the composed-level failures (`lip-ticks`, `chin-v`). Iki is called through the existing `lab/lib/iki-tool.mjs`. If Iki is not installed, the first three steps still run, the preview panel shows "Iki not installed, no composed preview" and `check-composed` is skipped.
- **AI-guided mode.** A toggle switches the side panel. For each failure it shows:
  - the failure in plain words (a fixed sentence per rule code, for example `edge-touch`: "This part runs off the edge of the picture, so some of it is missing.");
  - a proposal: the pixel fix from the `parts fix` table when one exists for the rule, otherwise a redraw prompt (stage 2 step 5);
  - before/after previews. For a pixel fix the after image is the real result. For a redraw it is the image returned by the redraw interface;
  - Accept, Reject and Edit buttons. Edit lets the novice change the prompt text or the fix parameters. Accept writes the part and reruns the pipeline above. Reject leaves the files unchanged.
- **Redraw interface.** `Redraw.redraw(partId, prompt, referencePath): Promise<PNG>`. Two implementations: `GeminiRedraw` (needs `GEMINI_API_KEY`, see [docs/decisions.md](../docs/decisions.md)) and `StubRedraw`, which returns a recorded PNG from `packages/fix-ui/test/recorded/`. The sandbox blocks image APIs, so tests and the offline mode use `StubRedraw`. The UI runs fully offline with it.
- **Approval.** The novice can approve while failures remain. Each remaining failure is a known problem and needs a typed reason (not empty). Before approval the UI shows a Known problems panel:
  - one row per failure that stays: the part, the rule, `measured` and `limit`, the typed reason;
  - the plain-words sentence of the rule (the same fixed sentence as in AI-guided mode);
  - one "What you will see" sentence per rule code, written for the film, for example `edge-touch` on the body: "The body ends in a cut-off edge at the bottom."

  The Approve button reads "Approve" with no failures and "Approve with N known problems" with N failures ("Approve with 1 known problem" for N = 1). Clicking it with N > 0 opens a confirmation that lists the N rows and has the buttons "Approve with N known problems" and "Go back". Approve writes `approved.json` in the parts folder (name chosen) with `approvedAt`, one sha256 per part PNG, the `layout.json` sha256 and `waived`: one entry per known problem with `part`, `rule`, `measured`, `limit`, `reason` and `waivedAt`. After approval, the parts list and the composed preview keep a "known problem" marker on every part with an entry in `waived`. The marker text is "known problem" and its tooltip is the reason.
- **Downstream use.** The next stage reads `approved.json`. The field `waived` is the list of known problems. A downstream report (for example the stage 3 film report) lists each entry with part, rule and reason. A missing or empty `waived` means no known problems. Editing any part after approval deletes `approved.json`, and with it the waivers.

### Edit tools

Ranges and defaults are chosen.

| Tool | What it does | Range and default |
|---|---|---|
| Selection: rectangle | Selects a box of pixels. | Whole px. |
| Selection: lasso | Selects the area inside a hand-drawn outline. | Closed on release. |
| Selection: magic wand | Selects the connected pixels within a colour tolerance of the clicked pixel. Shift adds, Alt subtracts. | Tolerance 0-255, default 32. |
| Selection actions | Move, scale, rotate, flip (horizontal or vertical), copy, paste, delete and fill with the paint colour. A selection limits paint, erase and bucket fill to its pixels. | Move in whole px. Rotate in 1 degree steps. Scale by 1-800 %. Scale and non-right-angle rotate use nearest neighbour, so no new colours appear. |
| Paint | Draws with the paint colour. | Size 1-64 px, default 8. Hardness 0-100 %, default 100. Opacity 1-100 %, default 100. |
| Erase | Makes pixels transparent. Same size, hardness and opacity as paint. | Size 1-64 px, default 8. |
| Bucket fill | Fills the connected pixels within a colour tolerance. | Tolerance 0-255, default 32. |
| Eyedropper | Sets the paint colour from the pixel under the cursor. | Key `I`. |
| Move and scale part | Moves or scales the whole part when nothing is selected. | As for selection actions. |
| Mirror | Repeats each stroke and each fill across a vertical axis through the part centre. | Off by default. Key `M`. |
| Zoom and pan | Zooms the canvas and pans it. A pixel grid shows at 800 % and above. | Zoom 100-3200 %, default fit to panel. Pan with Space and drag. |
| View toggle | Switches between the part alone and the composed preview. | Part view by default. Key `V`. |
| Reference overlay | Draws the reference picture (the sheet or the part's `.orig.png`) over the part at its placed position, for onion-skin comparison. | Opacity 0-100 %, default 50. Off by default. |
| Undo and redo | Steps back and forward in the history. | 50 steps. `Ctrl+Z`, `Ctrl+Shift+Z`. |

Shortcuts (chosen): `R` rectangle, `L` lasso, `W` wand, `B` paint, `E` erase, `G` bucket, `I` eyedropper, `M` mirror, `V` view, `Ctrl+C`, `Ctrl+V`, `Delete`, `Esc` clears the selection, `[` and `]` change brush size.

Out of scope: the story and film UI, live image API calls in tests, multi-user features, hosting and authentication, step 5's own batch regeneration CLI.

## Acceptance criteria

All use `lab/chars/fox-parts-v3/parts/` (copied to a temporary folder for each test) and the sheets in `assets/`.

**Open a parts folder**

1. `fix-ui lab/chars/fox-parts-v3/parts` starts in 5 s or less on port 5174 and lists every PNG in the folder with a badge.
2. Loading the parts of sheet 1 (`assets/image_2d6cf6ec.jpg`, after `parts detect`) shows the body with an `edge-touch` failure of 285 px and an overlay on the touching edge.
3. Selecting a part with no failure shows no failure rows and a pass badge.

**Open a whole sheet**

4. Opening `assets/image_2d6cf6ec.jpg` shows 8 boxes, one each for `face`, `eyewhite`, `iris`, `brow`, `nose`, `mouth_keyed`, `mouth_interior` and `body`. Opening `assets/image_fa0f2925.jpg` shows 10 boxes: those 8 plus `hair_front`, and 1 `unknown` with confidence under 0.5 (the closed-mouth reference line). Each box shows its label and confidence.
5. Relabel: changing the `unknown` box of sheet 2 to `brow` changes its `label` in the written `parts.json` to `brow` and changes nothing else in the file.
6. Drop: dropping the `unknown` box of sheet 2 gives a `parts.json` with 9 entries and no PNG for the dropped part.
7. Merge: merging `iris` and `eyewhite` of sheet 1 gives one entry with the union box and one PNG. The PNG pixels equal the two crops pasted at their sheet positions. The other 6 entries are unchanged.
8. Box edit: setting a box to x 100, y 100, width 50, height 40 writes a 50x40 PNG equal to that region of the sheet and sets the `bbox` in `parts.json` to the same values.
9. With no edits, Continue writes a folder byte-identical to the output of `parts detect <sheet> <out-dir>` with the same flags. With edits, only the edited entries and their PNGs differ.
10. With "trim mouth flicks" checked, the `mouth_keyed` crop of sheet 1 is byte-identical to the one from `parts detect --trim-mouth-flicks`.

**Edit**

11. Erase, paint, move and scale each change the canvas. Undo restores the exact pixels. Redo reapplies them. History holds 50 steps. A 51st step drops the oldest.
12. Selection limits painting, in each of the three modes. A rectangle, a lasso and a wand selection are each made on a test part. A paint stroke that crosses the selection edge changes only pixels inside the selection. An erase stroke does the same. The pixels outside are byte-identical to before.
13. Selection transforms keep pixels exact. Moving a selection by a whole-px offset keeps its pixels identical at the new place. Flipping twice returns the original pixels. Four 90 degree rotations return the original pixels. Scaling by 200 % and then 50 % adds no colour that was not in the selection. Copy then paste gives a pixel-identical copy.
14. The wand with tolerance 0 selects exactly the connected pixels of one colour. With tolerance 255 it selects every connected pixel. Bucket fill with the same tolerances changes the same pixel sets.
15. Mirror on: a stroke at x = 10 on a part 100 px wide also changes the pixels at x = 89. The result is symmetric about the centre axis.
16. Zoom 800 % shows the pixel grid. Zoom 400 % does not. The eyedropper on a pixel sets the paint colour to that pixel's RGBA.
17. Saving an edit writes the PNG, creates `<part>.orig.png` once, and `checks.json` changes to match a fresh `parts check` of the saved file.
18. Setting `mouth_inner.w` to 200 and saving writes `layout.json` and shows `lip-ticks` at 0 %. Setting it to 320 shows 7.2 %.
19. With Iki installed, the preview updates within 30 s of a save. With Iki absent, the panel shows "Iki not installed, no composed preview", the server returns no error and `checks.json` still updates.

**AI-guided mode**

20. The `mouth-corners` failure of sheet 1 (11.1 %) shows a plain-word sentence, the `trim-mouth-flicks` proposal and a before/after pair. Accept writes a part that measures 4.9 %.
21. The body `edge-touch` failure shows a redraw prompt. With `StubRedraw`, the after image is the recorded PNG. Reject leaves every file byte-identical.
22. Edit on a proposal changes the prompt text sent to `Redraw.redraw`. A unit test checks the text received.

**Approval and known problems**

23. With the body `edge-touch` failure open and no reason typed, Approve is disabled. With an empty or blank reason it stays disabled.
24. With one failure and a reason typed, the button text is exactly "Approve with 1 known problem". With two failures it is "Approve with 2 known problems". With none it is "Approve".
25. The Known problems panel lists each remaining failure with its part, rule, measured value, limit, reason and "What you will see" sentence. For the body `edge-touch` failure the sentence is "The body ends in a cut-off edge at the bottom."
26. Clicking "Approve with 1 known problem" opens a confirmation that lists that 1 row. "Go back" writes no file. Confirming writes `approved.json`.
27. `approved.json` has `approvedAt`, one sha256 per part PNG, the `layout.json` sha256 and `waived`. A test recomputes each hash and they match. Each `waived` entry has `part`, `rule`, `measured`, `limit`, `reason` and `waivedAt`, and the values equal the failure in `checks.json` and the typed reason.
28. After approval, the parts list row and the composed preview of the waived part show the text "known problem". A part with no waiver shows none. A page reload keeps the markers.
29. With no failures, approval writes `approved.json` with `waived` equal to `[]` and no "known problem" marker appears.
30. Saving any part after approval deletes `approved.json` and the markers.

**Screenshots and offline run**

31. Screenshot tests with Playwright capture nine states: default, sheet with detected boxes, failing part, editing, selection active, AI proposal, Known problems panel before approval, approved with no problems, approved with known problems. Each image is 1280x800 and is compared with a saved reference at a 0.1 % pixel difference limit (chosen). They run in the sandbox with Chromium from `@sparticuz/chromium` (the Playwright browser download is blocked). Same method as `lab/lib/browser.mjs`.
32. `npm test` in `packages/fix-ui` runs the unit and screenshot tests offline, with no network call and no `GEMINI_API_KEY`.

## Open questions

None.
