# Decisions

Approved by the repository owner for the proof of concept (POC).

| Topic | Decision | Reason |
|---|---|---|
| Interface | Command-line tool first. One exception: a local web UI for the character fix step (M1b), right after M1. The story and film web interface stays after M3. | Fastest path to a working pipeline. Rounds 3-8 needed a human choice on every character, and `checks.json`, `fixes.json` and `layout.json` are ready for a UI to read. This changes the earlier "web interface after M3" decision. It was made on the owner's request. |
| Use | Personal use for the POC. | Licensing review is deferred, see "Licensing review before commercial use". |
| Voice | Kokoro (Apache-2.0, runs locally, free). | No cost, no API key. |
| Budget | Low. Target: US$1 or less per character for image generation. | POC. Set a billing budget alert on the API account. |
| Image API | Google Gemini API image model (the model behind "Nano Banana"). | See below. |

## Image API

### Primary: Gemini API image model

- Both parts sheets in `assets/` came from this model in the Gemini app.
- It accepts reference images and edits. Stage 2 step 5 (regenerate failing parts with the reference attached) needs both.
- The key is read from the environment variable `GEMINI_API_KEY`. It is never committed.

### Candidate to compare later: OpenAI `gpt-image-1` family

This includes the cheaper "mini" variant. It returns transparent backgrounds natively, which would remove the magenta keying. Compare it against Gemini on the test set before choosing.

### Ruled out for this step

| Option | Reason |
|---|---|
| Text-only models, such as FLUX schnell on Cloudflare Workers AI | Free or cheap, but take no reference image. |
| Local open models (FLUX Kontext dev, Qwen-Image-Edit) | Need a GPU. The development sandbox has none. |

### Prices (unverified)

These figures come from the orchestrator's knowledge up to 2025. Web search was unavailable and the pricing pages returned HTTP 403 when this was written. Check current prices before enabling billing.

| Model | Price per image |
|---|---|
| Gemini image model | about US$0.04. About half that through the Batch API. |
| `gpt-image-1`, low to medium quality | about US$0.01-0.04 |

Estimate per character: about 10 parts plus retries, so 15-25 images. At the unverified Gemini price that is US$0.60-1.00.

## Network constraint

The development sandbox runs in network mode `COMMON_DEPENDENCIES` (allowlisted package domains only).

- The proxy refuses CONNECT with 403 to `generativelanguage.googleapis.com`, `aiplatform.googleapis.com`, `api.openai.com`, `fal.run`, `api.replicate.com`, `api.cloudflare.com`, `api.together.xyz`, `api.bfl.ai`, `openrouter.ai` and the Hugging Face endpoints.
- GitHub, npm and PyPI work.

The image API call cannot run in the sandbox. It runs on the owner's machine or in a session with open internet access. The pipeline therefore keeps accepting a hand-supplied sheet, and the API client is tested against recorded responses, not live calls.

## Licensing review before commercial use

Open items. None blocks the POC.

- Image API terms (Gemini, OpenAI): ownership and permitted use of generated images.
- ElevenLabs versus Kokoro, if ElevenLabs is added.
- Rigby2D demo characters are evaluation-only. Do not ship them.
- Component licenses are listed in [lab/README.md](../lab/README.md).
