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

- **Load.** `fix-ui <parts-dir>` serves the app. It reads the parts folder (`*.png`, `boxes.json`, `checks.json`, `fixes.json`, `layout.json`) and lists every part with a pass or fail badge.
- **Show checks.** A selected part shows its failures in a side panel, one row per `{rule, message, measured, limit}`. A rule with a location is drawn on the part as an overlay: `edge-touch` marks the touching edge, `mouth-corners` the corner strips, `iris-centred` the offset. A rule without a location shows in the panel only.
- **Manual edit tools.** Erase, paint (colour picker, size 1-64 px), move and scale. Undo and redo with a history of 50 steps (chosen). Save writes the PNG back to the parts folder. The original is kept once as `<part>.orig.png`.
- **Layout editor.** Number fields for every `layout.json` value (for example `mouth_inner.w`). Save writes `layout.json`.
- **After each save** the backend runs, in order: `parts check`, `parts fix`, `parts place`, then Iki compose, then `parts check-composed`. The UI updates `checks.json` results, shows the composed preview and shows the composed-level failures (`lip-ticks`, `chin-v`). Iki is called through the existing `lab/lib/iki-tool.mjs`. If Iki is not installed, the first three steps still run, the preview panel shows "Iki not installed, no composed preview" and `check-composed` is skipped.
- **AI-guided mode.** A toggle switches the side panel. For each failure it shows:
  - the failure in plain words (a fixed sentence per rule code, for example `edge-touch`: "This part runs off the edge of the picture, so some of it is missing.");
  - a proposal: the pixel fix from the `parts fix` table when one exists for the rule, otherwise a redraw prompt (stage 2 step 5);
  - before/after previews. For a pixel fix the after image is the real result. For a redraw it is the image returned by the redraw interface;
  - Accept, Reject and Edit buttons. Edit lets the novice change the prompt text or the fix parameters. Accept writes the part and reruns the pipeline above. Reject leaves the files unchanged.
- **Redraw interface.** `Redraw.redraw(partId, prompt, referencePath): Promise<PNG>`. Two implementations: `GeminiRedraw` (needs `GEMINI_API_KEY`, see [docs/decisions.md](../docs/decisions.md)) and `StubRedraw`, which returns a recorded PNG from `packages/fix-ui/test/recorded/`. The sandbox blocks image APIs, so tests and the offline mode use `StubRedraw`. The UI runs fully offline with it.
- **Approval.** The Approve button is enabled when no part has a failure, or when each remaining failure has been waived with a typed reason. Approve writes `approved.json` in the parts folder (name chosen) with `approvedAt`, one sha256 per part PNG, the `layout.json` sha256, and `waived` (rule, part, reason). The next stage reads this file. Editing any part after approval deletes `approved.json`.

Out of scope: the story and film UI, live image API calls in tests, multi-user features, hosting and authentication, step 5's own batch regeneration CLI.

## Acceptance criteria

All use `lab/chars/fox-parts-v3/parts/` (copied to a temporary folder for each test) and the sheets in `assets/`.

1. `fix-ui lab/chars/fox-parts-v3/parts` starts in 5 s or less on port 5174 and lists every PNG in the folder with a badge.
2. Loading the parts of sheet 1 (`assets/image_2d6cf6ec.jpg`, after `parts detect`) shows the body with an `edge-touch` failure of 285 px and an overlay on the touching edge.
3. Selecting a part with no failure shows no failure rows and a pass badge.
4. Erase, paint, move and scale each change the canvas. Undo restores the exact pixels. Redo reapplies them. History holds 50 steps. A 51st step drops the oldest.
5. Saving an edit writes the PNG, creates `<part>.orig.png` once, and `checks.json` changes to match a fresh `parts check` of the saved file.
6. Setting `mouth_inner.w` to 200 and saving writes `layout.json` and shows `lip-ticks` at 0 %. Setting it to 320 shows 7.2 %.
7. With Iki installed, the preview updates within 30 s of a save. With Iki absent, the panel shows "Iki not installed, no composed preview", the server returns no error and `checks.json` still updates.
8. In AI-guided mode, the `mouth-corners` failure of sheet 1 (11.1 %) shows a plain-word sentence, the `trim-mouth-flicks` proposal and a before/after pair. Accept writes a part that measures 4.9 %.
9. In AI-guided mode, the body `edge-touch` failure shows a redraw prompt. With `StubRedraw`, the after image is the recorded PNG. Reject leaves every file byte-identical.
10. Edit on a proposal changes the prompt text sent to `Redraw.redraw`. A unit test checks the text received.
11. Approve is disabled while a failure has no waiver. With every failure waived, it writes `approved.json` with one sha256 per part PNG. A test recomputes each hash and they match.
12. Saving any part after approval deletes `approved.json`.
13. Screenshot tests with Playwright capture five states: default, failing part, editing, AI proposal, approved. Each image is 1280x800 and is compared with a saved reference at a 0.1 % pixel difference limit (chosen). They run in the sandbox with Chromium from `@sparticuz/chromium` (the Playwright browser download is blocked). Same method as `lab/lib/browser.mjs`.
14. `npm test` in `packages/fix-ui` runs the unit and screenshot tests offline, with no network call and no `GEMINI_API_KEY`.
