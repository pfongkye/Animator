# @iki/animate

Makes a talking-head MP4 from one character sheet. It chains the steps of rounds 6 to 8 in `lab/FINDINGS.md`.

## Use

```bash
lab/setup.sh --pipeline                      # once: installs the lab without the three spike repositories
npm install --prefix packages/parts          # once
npm install --prefix packages/animate        # once
node packages/animate/bin/animate.mjs assets/image_2d6cf6ec.jpg --line "Hello, I'm the fox" --out fox.mp4
```

Writes `fox.mp4` and `fox.report.md` and `fox.report.json` (same name as `--out`, extension `.report.md`). It prints one line per step.

| Option | Meaning | Default (chosen) |
|---|---|---|
| `--line <text>` or `--line-file <file>` | The line to speak. Control characters become spaces. Up to 300 characters. | `Hello, I'm the fox.` |
| `--out <file.mp4>` | Video path. | `<sheet name>.mp4` |
| `--report <file.md>` | Markdown report path. The JSON report sits next to it. | `<out without .mp4>.report.md` |
| `--voice <name>` | Kokoro voice. | `af_heart` |
| `--landmarks <file>` | Landmarks for placement. | `lab/chars/fox/landmarks.json` |
| `--mouth-sheet <image>` | Take `mouth_keyed` from this image (for example `assets/image_44c08d26.png`) and keep the rest from the sheet. | none |
| `--parts <folder>` | Use a parts folder approved in the fix UI instead of a sheet. Steps 1 to 3 are replaced by one step that copies the approved PNGs and checks them. Every PNG must match its sha256 in `approved.json`, and no other PNG may be there, so the video shows what was approved. The waivers come from that `approved.json`. Not with a sheet or `--mouth-sheet`. | none |
| `--redraw` | After step 3, redraw the parts that still fail with `parts redraw` (specs/M1-redraw.md), the sheet as reference. **Spends Gemini calls** (at most 6 per run, 2 per part) and needs `GEMINI_API_KEY`. Not with `--parts`. | off |
| `--offline` | With `--redraw`: use the recorded drawings in `packages/parts/test/recorded/`, no network call. | off |
| `--approved <approved.json>` | Output of the fix UI. Problems that match a `waived` entry (part and rule) are listed as waived. They are still in the report. | none |

Exit codes: 0 video written (problems are in the report), 1 unexpected error, 2 usage error, 3 stopped before a video (report written).

## Steps

With `--parts`, steps 1 to 3 become: read the approved parts (hash check, then `parts check`).

1. `parts detect` with `--trim-mouth-flicks` and `--clean-mouth-interior`. Stops if the sheet lacks one of face, eyewhite, iris, brow, nose, mouth_keyed, mouth_interior, body.
2. With `--mouth-sheet`: detect and fix that image, copy its `mouth_keyed.png`.
3. `parts fix` (checks, fixes, despill). Failing rules go to the report. They do not stop the run.
4. A neck stub longer than 140 canvas px (top rows narrower than 0.6 of the widest row) is cut from the top, so the shoulders stay on screen. Then cut the body from the bottom so that, at its placed width, it spans the neck line to the canvas bottom. The neck line is `neckTop` of `packages/parts`: 30 px above the placed chin, never above `neckTopY`. A taller body would hide the neck behind the face, and the rig rejects tall bodies. The report says so.
5. `parts place --hair-back` with the landmarks. A sheet with no `hair_front` gets an empty one (two alpha-1 pixels), so nothing is drawn.
6. `parts fix-chin`, `fix-teeth`, `fix-lower-lip`, `fix-tuft` (the tuft is skipped without `hair_front`).
7. Iki `compose_layers_from_parts`, `measure_layers`, `parts check-composed` (lip ticks, chin V). Warnings go to the report.
8. Iki `auto_rig_from_layers` and `validate_iki`.
9. Kokoro speaks the line, Rhubarb makes the mouth cues, `lab/spikes/iki/render-animate.mjs` renders 1280x720 at 30 fps. The clip is 0.5 s of lead, the voice, and 0.5 s of tail, rounded up to 0.1 s. The limit is 60 s.

A step that Iki rejects (for example a mouth outline that is not closed) stops the run at that step. The report names the step and the Iki message.

Work files go to `lab/.animate/<sheet name>/` (ignored by git, deleted at the start of the next run for the same name).

## Limits

- Only the fox has a landmarks file. Any other character is placed with the fox proportions until landmarks can be measured.
- With `--parts`, a `layout.json` edited in the fix UI is not used yet. The report says so, and the parts are placed from the landmarks.
- With a sheet, the body is not redrawn. `edge-touch` on the body (285 px on sheet 1, 606 px on sheet 2) is a known problem in every report.

## Run it on GitHub

See the workflow `.github/workflows/animate.yml` and the section "Animate workflow" below.

### Animate workflow

Triggers: `workflow_dispatch` (inputs `sheet`, `line`, `mouth_sheet`) and a push to `main` that changes `inputs/**`.
On a push the workflow takes the sheets (png, jpg, jpeg, webp, at most 5) added or changed in all commits of the push. Its line comes from `inputs/<sheet name>.txt` if that file exists.
The output is the artifact `animate-<run id>` (videos and reports, kept 14 days) and the report in the run summary.

Access: the job `authorize` runs first and compares `github.actor` and `github.triggering_actor` with the logins in `.github/animate-allowed-users.txt`. The job `animate` needs `authorize`, so it does not start for anyone else. The list and the gate script are read from the default branch, not from the dispatched ref, and the `animate` job runs only on `main`. The list holds `pfongkye`. To add a person, add their login on a new line in that file and merge a pull request. The check is `.github/scripts/check-actor.mjs`.
GitHub also limits who can start `workflow_dispatch` or push to `main`: write access to the repository. The allowlist narrows that further.
Limit: a user with write access can push a branch with a changed workflow file and run that. The allowlist cannot stop this, because a branch controls its own workflow file. The hard boundary is write access: the only collaborator today is `pfongkye`. `.github/CODEOWNERS` assigns `.github/` to the owner, which takes effect when branch protection requires code owner review.
The workflow has `permissions: contents: read`, uses no secrets, and has no `pull_request` or `pull_request_target` trigger.

Logs and artifacts of a public repository are visible to everyone who can see the repository. Anyone signed in to GitHub can download its artifacts. The allowlist controls who can run the workflow, not who can see the result.
