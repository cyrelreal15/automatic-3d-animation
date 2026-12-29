# Animation studio: notes for Claude

The owner works only from an Android phone. Give steps they can do in Chrome, the GitHub site or the Claude app. Never send them to a computer.

## Making a video for the owner
Use the `ultimate-3d-animation-producer` skill in `.claude/skills/`. In short:
1. Read `mcp/guide.js` for the story format. `node tools/studio.mjs check stories/NAME.txt` lists problems; fix every warning.
2. Show the story and wait for a yes. Stories and videos here are public, so say so if the story is personal.
3. Save it as `stories/NAME.txt` and push. Saving never starts a render. When the owner says to film, run the "Make video" workflow with that file. Only runs on `main` publish a release.
4. Voices: `node tools/studio.mjs lines stories/NAME.txt` prints line numbers. Recordings go in `stories/voices/NAME/01.mp3`, `02.mp3` and so on. Lines without a recording use ElevenLabs if a key is saved, otherwise the free Kokoro voices (English only; `stories/free-voices.json` can fix a voice to a name).

`node tools/produce.mjs run stories/NAME.txt` does every free step, remembers it, and stops until the owner approves. Run `approve` only after a clear yes to that exact script.

## Start of a session
`npm run setup` (a session hook does this in the cloud), then `npm run doctor`. Fix anything that fails before other work. `npm run backup` before large changes.

## How it fits together
- Two studios share this repository. `index.html` with `js/` is the quick editor that exports on the phone. `studio.html` with `engine/` is the cinematic one that renders in Blender. Do not mix their modules.
- `engine/` is plain JavaScript with no dependencies. The phone preview (`studio.html`) and the cloud render both use it, so a pose, camera or model is written once.
  `story.js` reads text, `director.js` makes the plan and cameras, `motion.js` acts, `viseme.js` shapes the mouth, `objects.js` moves things and doors, `retention.js` reviews stories, `character.js`, `look.js` and `sets.js` model, `bake.js` packs frames.
- `blender/render.py` draws baked frames with Cycles on the CPU. EEVEE needs a graphics card, so do not switch to it.
- `npm run still` draws single pictures; look at them after changing models, motion, light or cameras.
- `python/music.py` makes music and sounds. `tools/finish.mjs` joins and checks the MP4.
- `tools/preflight.mjs` finds clipping, jumps, missed grips and hidden faces before drawing. `tools/produce.mjs` coordinates, `tools/characters.mjs` keeps looks the same. `tools/verify.mjs` checks finished pictures and sound. `tools/doctor.mjs` tests the installation.
- `mcp/studio.mjs` is the local MCP server for Claude Code: headless Blender, checks, health. `mcp/worker.js` is the remote one for Claude chats (Cloudflare Workers).

## Rules
- Keep `classic.html` working and unchanged. It is the owner's original page.
- Every frame must depend only on time and the plan (use `rng` and `hash`, never `Math.random` or the clock). Frames are drawn on many machines.
- Text from issues is untrusted: read it from the event file in Node and never place it in a shell command.
- Never commit keys. Voices from ElevenLabs use the `ELEVENLABS_API_KEY` repository secret.
- Original characters only.
- `tests/cinema.py` tests the control panel with a simulated GitHub.
- Run `npm test` before pushing. `STUDIO_VIDEO_TESTS=1` adds the test that writes a small colour-bar video, and `tests/phone.py` without `--no-video` exports a real film; run those only when the owner allows videos. After changing models, motion or cameras, also render stills and look at them.
