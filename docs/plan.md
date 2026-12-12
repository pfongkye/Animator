# Plan

## Goal

A novice turns a story idea into a finished 2D animation of 10-15 minutes. Each stage writes files that the next stage reads. Any stage can be rerun or replaced on its own.

## Stages

| # | Stage | Input | Output | Built with |
|---|---|---|---|---|
| 1 | Story | idea | script, then shot list (JSON: shots, duration, characters, dialogue, action, camera) | AI model, templates |
| 2 | Character input | reference picture | parts sheet, checked part files, rigged character | Gemini image model, Iki composer and auto-rig. Rigby2D later for full bodies |
| 3 | Voice | dialogue | speech per character, mouth cues | Kokoro (local), Rhubarb. ElevenLabs is a later option |
| 4 | Scene | shot list, characters | timed scene file (motions, expressions, camera, background) | Iki motions and expressions, generated backgrounds |
| 5 | Render | scene file | frames, then MP4 with sound | our headless renderer, FFmpeg |
| 6 | Checks | video | report (loudness, shot lengths, broken frames) | FFmpeg, frame checks |

## Stage 2 is the first to iterate

Rounds 3-5 in [lab/FINDINGS.md](../lab/FINDINGS.md) showed that better prompts fix most of the art. Every character still needed hand fixes to proportions, placement and some parts. The steps to automate:

1. Find the parts on the sheet by their shapes, not a fixed grid, and decide which part each one is. ([specs/M1-part-detection.md](../specs/M1-part-detection.md))
2. Check each part against Iki's rules, with a clear reason per failure: outline closed, mouth green flat, nothing past the mouth corners, no part touching the image edge, iris centred. ([specs/M1-part-checks.md](../specs/M1-part-checks.md))
3. Fix automatically what can be fixed: trimming, outline removal, background-edge cleanup (done by hand in rounds 4-5). ([specs/M1-part-fixes.md](../specs/M1-part-fixes.md))
4. Work out placement and proportions from the reference picture. This replaces the hand layout overrides of rounds 4-5. ([specs/M1-placement.md](../specs/M1-placement.md))
5. Regenerate only the failing parts, with a targeted prompt per part and the reference attached, through the image API.
6. Approval: the novice sees a contact sheet and approves it or asks for a redo.

Steps 1 and 2 are merged. Steps 3 and 4 have specs. Steps 5 and 6 get their own specs after steps 3 and 4 merge.

Test set: the two fox sheets in `assets/` (`image_2d6cf6ec.jpg`, `image_fa0f2925.jpg`) plus 2-3 new characters.
Measure: hand fixes per character. Target: zero.

The pipeline keeps accepting a sheet supplied by hand, as `assets/` does today. The image API call (step 5) is optional.

## Software factory

- `packages/`: one TypeScript package per stage.
- `specs/`: one file per feature, with acceptance criteria.
- `lab/`: experiments. Not production code.
- CI on GitHub Actions `ubuntu-latest`: lint, type check, unit tests, and a 5-second test render compared against saved reference frames.
- An agent builds each spec on its own branch and opens a PR. The repository owner reviews it. Review comments that recur go into the conventions.

## Milestones

| Milestone | Done when |
|---|---|
| M0 | The lab reruns from the repo alone: setup script, dependencies, model download. ([specs/M0-reproducible-lab.md](../specs/M0-reproducible-lab.md)) |
| M1 | Stage 2 is automated. Sheet in, rigged character out, no hand fixes on the test set. |
| M2 | One talking shot built entirely from a shot list. |
| M3 | A 60-90 second film with 2 characters, 1 background and music. A web interface starts after this. |
| M4 | Full-body characters and walking (Rigby2D). |
| M5 | A 10-15 minute film. |

M0 is needed because the lab runs only in the sandbox where it was written. `node_modules`, the Kokoro models, Rhubarb, ffmpeg and the bundled harness are not committed, and some commands are undocumented.
