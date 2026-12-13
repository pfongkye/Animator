# Inputs for the Animate workflow

Put a character sheet here (`fox.png`, `fox.jpg`, `fox.jpeg` or `fox.webp`) and push it to `main`.
The workflow "Animate" makes `fox.mp4` and `fox.report.md`. See `packages/animate/README.md`.

| Optional file | Effect |
|---|---|
| `fox.txt` | The line to speak (up to 300 characters). Without it the line is "Hello, I'm the fox." |
| `fox.approved.json` | Output of the fix UI. Its `waived` entries are marked as waived in the report. |

Only the users in `.github/animate-allowed-users.txt` can run the workflow.
