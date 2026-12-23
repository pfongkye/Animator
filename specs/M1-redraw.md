# M1: Redraw failing parts

Stage 2, step 5. See [docs/plan.md](../docs/plan.md). Depends on [M1-part-checks.md](M1-part-checks.md), [M1-part-fixes.md](M1-part-fixes.md) and [M1-placement.md](M1-placement.md).

## Problem

`parts fix` marks a part `needsRegeneration` when it still fails after the pixel fixes, or when its failure has no pixel fix. The fox body is one on both sheets: `edge-touch` 285 px on sheet 1 and 606 px on sheet 2, because it runs off the bottom of the sheet. Nothing redraws such a part today except the fix UI's AI-guided mode, one part at a time and by hand. `packages/animate` keeps the part and lists the problem.

The redraw pieces exist in `packages/fix-ui/server`: the `Redraw` interface, `StubRedraw` (recorded drawings), `GeminiRedraw` (`gemini-2.5-flash-image`, never run against the live API), and `buildPrompt` (common rules, part text, one sentence per failed rule from `rules-text.ts`).

## Scope

- Move `Redraw`, `StubRedraw`, `GeminiRedraw`, `buildPrompt`, `PART_TEXT`, `COMMON_RULES` and the `redraw` sentences of `RULE_TEXT` to `packages/parts/src/redraw/`. `packages/fix-ui` imports them from there. Its behaviour and tests do not change.
- A function `redrawDir(partsDir, options)` and a CLI `parts redraw <parts-dir> --reference <image> [--offline] [--max-calls <n>] [--attempts <n>]`.
- Input: a parts folder after `parts fix` (PNGs, `parts.json`, `checks.json` with `needsRegeneration`) and a reference image: the sheet, or the source picture when there is one.
- For each part marked `needsRegeneration`, in `parts.json` order:
  1. Build the prompt with `buildPrompt(label, failed rule codes)`.
  2. Call `Redraw.redraw(id, prompt, reference)`.
  3. Run `parts detect` on the returned image. Take the crop with the part's label and the highest confidence. No crop with that label is a failed attempt.
  4. Run `parts fix` and `parts check` on that crop alone.
  5. Passes: keep it. Fails: try again with one more prompt line, "The last drawing failed: <rule sentence>.", up to `--attempts` (default 2, chosen).
- A kept redraw replaces `<part>.png`. The first replacement also writes `<part>.orig.png`, as the fix UI does. `checks.json` is rewritten. A part that still fails after the last attempt keeps its last passing-or-original PNG and stays `needsRegeneration`.
- `redraws.json`: one entry per call, with `id`, `attempt`, `prompt`, `rules` (the failed codes sent), `result` (`kept`, `failed`, `no-crop`, `error`) and `after` (the failures of the redrawn crop).
- Spend limit: `--max-calls` (default 6, chosen: about US$0.24 at the US$0.04 per image in [docs/decisions.md](../docs/decisions.md)). The run stops calling at the limit, lists the parts not tried, and exits 1. Every run prints the number of calls made.
- Redraw choice, the same as the fix UI: `--offline` uses `StubRedraw`. Without it `GeminiRedraw` is used and `GEMINI_API_KEY` must be set, else the run exits 2 before any work. The key never reaches stdout, stderr, `redraws.json` or an error text.
- `packages/animate`: a `--redraw` flag runs `redrawDir` after "check and fix parts" and before "limit body height", with the sheet as reference. Off by default, because it spends. With `--parts` it is refused: an approved folder is not changed.
- Out of scope: adding a part the sheet lacks (`hair_front`, `hair_back`), redrawing for composition-level rules (`lip-ticks`, `chin-v`), and a fix UI change.

## Acceptance criteria

1. After the move, `npm test` in `packages/fix-ui` passes with no test changed except import paths.
2. Sheet 1 after `parts detect --trim-mouth-flicks --clean-mouth-interior` and `parts fix`: `parts redraw --offline` redraws only `body`. It makes 1 call. The new `body.png` passes every part rule, `body.orig.png` equals the old `body.png`, and `checks.json` has no `needsRegeneration`.
3. A stub that returns a failing drawing first and a passing one second: the run makes 2 calls, the second prompt has the "The last drawing failed" line, and `redraws.json` has `failed` then `kept`.
4. A stub that always fails: after `--attempts 2` the part keeps its PNG byte-identical, stays `needsRegeneration`, and the run exits 1.
5. A stub drawing with no crop of the part's label is recorded as `no-crop` and counts as an attempt.
6. `--max-calls 1` with two parts to redraw: 1 call, the second part is listed as not tried, exit 1.
7. Without `--offline` and without `GEMINI_API_KEY`: exit 2, no file written. With a key set and a mocked `fetch` that fails with the key in its message, no output and no file contains the key.
8. A folder with no `needsRegeneration`: 0 calls, no file changed, exit 0.
9. `animate --redraw` on sheet 1 offline: the report has no `edge-touch` problem for `body`, and the steps list "redraw parts" with its call count. `animate --parts <dir> --redraw` exits 2.
10. `npm test` in `packages/parts` and `packages/animate` runs offline, with no network call and no key.
11. Live run, on the owner's machine and not in CI: `parts redraw` with Gemini on both sheets. Record in `lab/FINDINGS.md` the calls made, the parts kept, and the hand fixes still needed (target: zero).

## Open questions

- Reference image: the whole sheet (default here) or the source picture? Only the sheet exists for the two fox sheets.
- Are the default limits right: 2 attempts per part and 6 calls per run?
