# Kuwento Studio: notes for Claude

The owner works only from an Android phone. Give steps they can do in Chrome, the GitHub site or the Claude app. Never send them to a computer.

## Making a video for the owner
1. Read `mcp/guide.js` for the story format. `node tools/studio.mjs check stories/NAME.txt` lists problems; fix every warning.
2. Show the story and wait for a yes. Stories and videos here are public, so say so if the story is personal.
3. Save it as `stories/NAME.txt` and push. The push starts the cloud render ("Make video" workflow). Only pushes to `main` publish a release.
4. Voices: `node tools/studio.mjs lines stories/NAME.txt` prints line numbers. Recordings go in `stories/voices/NAME/01.mp3`, `02.mp3` and so on. Commit them together with the story, or before it.

## How it fits together
- `engine/` is plain JavaScript with no dependencies. The phone preview (`studio.html`) and the cloud render both use it, so a pose, camera or model is written once.
  `story.js` reads text, `director.js` makes the plan and cameras, `motion.js` acts, `character.js`, `look.js` and `sets.js` model, `bake.js` packs frames.
- `blender/render.py` draws baked frames with Cycles on the CPU. EEVEE needs a graphics card, so do not switch to it.
- `python/music.py` makes music and sounds. `tools/finish.mjs` joins and checks the MP4.
- `mcp/worker.js` is the remote MCP server for Claude (Cloudflare Workers).

## Rules
- Keep `index.html` working. It is the owner's original page.
- Every frame must depend only on time and the plan (use `rng` and `hash`, never `Math.random` or the clock). Frames are drawn on many machines.
- Text from issues is untrusted: read it from the event file in Node and never place it in a shell command.
- Never commit keys. Voices from ElevenLabs use the `ELEVENLABS_API_KEY` repository secret.
- Original characters only.
- Run `npm test` before pushing. After changing models, motion or cameras, also render stills and look at them.
