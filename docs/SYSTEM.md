# System

## How a film moves through it
1. **Phone**: `studio.html` previews the story with Three.js. `engine/` decides every pose, camera and model.
2. **Check**: `tools/preflight.mjs` stops overlapping people, jumps and broken poses, and warns about hidden faces and captions that are too fast.
3. **Voices**: your recordings first, then ElevenLabs if a key is saved, otherwise the free Kokoro voices (English).
4. **Cloud render**: GitHub splits the film into parts of at most about 300 frames. Eight ran at once when measured. Blender (Cycles) draws them. A crash or damaged frame is drawn again, up to three times.
5. **Finish**: `python/music.py` makes music and place sounds, FFmpeg joins everything, and `tools/verify.mjs` looks for black, frozen or flickering pictures, silence and distortion. A lost part stops the job and is named.

## Connections
| Tool | How it is connected |
| --- | --- |
| Claude Code | `CLAUDE.md`, `.mcp.json`, and a start hook that installs the studio in cloud sessions |
| Blender MCP | `mcp/studio.mjs`: headless, because there is no Blender window to attach to |
| Claude app chats | `mcp/worker.js`, a remote MCP server. Needs your own free Cloudflare account ([steps](ANDROID.md#e-claude-connector-optional)) |
| GitHub | Actions run the tests and the cloud render; Releases hold finished videos |

## Installing
In a Claude session on this repository it happens by itself. By hand: `npm run setup && npm run doctor`. It needs Linux, Node 22+ and, for Blender 5.3, Python 3.13 (or `uv`, which fetches it).

## Keeping it up to date
`npm run versions` compares every part with its official registry. Upgrade one part at a time, then run `npm run doctor` and `npm test`.
- After changing `three`, run `npm run vendor`. Three.js no longer ships a minified file, so the phone's copy is built here.
- FFmpeg stays on Ubuntu's build, which gets security fixes by itself. The studio also passes its tests on FFmpeg 9.1.
- Node 22, 24 and 26 pass the tests. The cloud uses 24.
- GitHub Actions are pinned to exact commits, so nobody can change them under us.

## Lip-sync
`engine/viseme.js` shapes the mouth. Free voices supply the real sounds that were spoken. Recordings use spelling rules for Filipino, Taglish and English, and move only while there is sound, so odd English spellings can be slightly off. Lips meet for at least one picture on M, B and P.

## Blender
Every frame gets a soft glow and slightly darker corners in Blender's compositor (`--plain` leaves them out). `blender/abilities.py` proves that inverse kinematics, skinning, face shapes, rigid bodies, cloth, procedural modelling and glTF work here. Films use the studio's own pose engine instead of physics, because every frame must be drawable alone on any machine.

Cycles runs on the processor. EEVEE needs a graphics card, which free cloud machines do not have. Tried without one on 2026-12-30, it did not finish a single picture in 200 seconds, so it is not used. `blender/calibrate.py` draws three plain balls and checks that each lands where the preview engine says, within 3 pixels.

## Known limits
- Free machines have no graphics card, so rendering takes time: about 13 seconds a frame at standard quality, measured on 2026-12-29 with 8 machines (before standard quality was made a little faster, so expect this or better). That is roughly 35 to 45 minutes for a 40-second Short and 9 hours for a 10-minute film. `npm run check` estimates each story.
- For films over 3 minutes use the **long** quality: half-size pictures, 15 drawings a second, enlarged to 1080p. On one test machine a picture took 6.0 s against 17.4 s for standard. That suggests about 2 hours for a 10-minute film instead of 9. It has not been measured in the cloud yet.
- The quick editor (`index.html`) still has its own simpler mouth movement.
- The free voices speak English, not Filipino.
- The Blender, Termux or other apps on a phone cannot be controlled by Claude or by this repository.
- The two studios use different story formats and character models.
- Checks for clipping compare people with each other and look for hidden faces. Every pick-up, hand-over, throw and door is measured, but not every finger, sleeve or piece of clothing.
