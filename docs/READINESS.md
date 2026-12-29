# Readiness, 30 December 2026

No video was made during this upgrade. Still pictures were drawn to check poses, places and faces.

**VERIFIED** means a test ran and passed. **PARTLY** means some of it is proven. **NEEDS YOU** means it waits for something only the owner can do.

## Parts

| Part | State | Evidence or what is missing |
| --- | --- | --- |
| Script reader, staging, cameras | VERIFIED | Automatic tests, and a synthetic script of over 11 minutes with every new action |
| Object handling and doors | VERIFIED | 112 combinations of action, body and format: every hand within 5 cm, nothing jumps |
| 23 feelings, listening, blinking, gestures | VERIFIED | Tests, and the nine new faces checked by eye |
| Lip sync, free voices | VERIFIED | Real phonemes from the voice engine; lips close on M, B and P; mouth closed in pauses |
| Lip sync, own recordings | PARTLY | Spelling rules and loudness. Single sounds are close, not exact |
| 28 places, 5 kinds of light | VERIFIED | Every combination builds; the four new places checked by eye |
| Story review | VERIFIED | Separates a dull script from a strong one. It cannot judge meaning or predict views |
| Character book | VERIFIED | Stops when a look changes |
| Coordinator and approval gate | VERIFIED | Stops before voices and pictures, loses approval after an edit, resumes without repeating parts |
| Control panel | VERIFIED in Chrome at phone size | NEEDS YOU: not opened on your own phone yet |
| Blender drawing | VERIFIED for still pictures | |
| Whole film from start to end with this version | NOT TESTED | Needs approval, because it makes a video |
| Cloud filming | NEEDS YOU | Starts working after the pull request is merged |
| Long quality | PARTLY | Speed measured on one machine only. Cloud time is an estimate |
| Music, joining, final checks | PARTLY | Unchanged. The test that writes a small file was skipped to respect "no video" |
| Claude Code connection | VERIFIED | 9 tools answer |
| Connector for ordinary Claude chats | NEEDS YOU | Code tested here; needs your Cloudflare account |
| ElevenLabs | NEEDS YOU | Tested with a stand-in. Needs a key and uses your credits |
| Producer skill | VERIFIED against the engine | Its templates, file names and word lists are tested |

## Not implemented
Fighting, picking things up from the floor, two people carrying one thing, cloth, soft-body, liquid and hair simulation, motion capture and retargeting, crane shots and rack focus, speech recognition, noise reduction on recordings, 4K export, voices that change with feeling, WebGPU, sign-in inside the panel (GitHub's own sign-in protects filming).

## Faults found and fixed
- Hands snapped about 30 cm in one picture whenever someone started or stopped speaking.
- People slid back to their mark after running.
- "Runs in" was not understood as an entrance.
- Confused, curious, excited, relieved and confident were all drawn as other feelings.

## Tools

| Tool | Installed | Latest | Decision |
| --- | --- | --- | --- |
| Blender (bpy) | 5.3.1 | 5.3.1 | current |
| NumPy | 2.6.0 | 2.6.0 | current |
| Kokoro voices | 0.7.0 | 0.7.0 | current |
| soundfile | 0.14.0 | 0.14.0 | current |
| Three.js | 0.188.0 | 0.188.0 | upgraded: brings back ground shadows in the preview; minified here with `npm run vendor` |
| Node.js | 22 here, 24 in the cloud | 26 | all three pass the tests; version 20 is no longer supported |
| Python | 3.13.18 | not compared | kept: Blender 5.3 needs 3.13 |
| FFmpeg | 6.1.1 | 9.1 | kept: Ubuntu's build gets security fixes by itself. 9.1 passes the tests |
| GitHub actions | checkout, setup-node, setup-python v7; cache v6 | same | upgraded and pinned to exact commits |

`npm audit`: no known vulnerabilities. No keys found in the full history.

## Limits and costs
- Free machines have no graphics card. EEVEE was tried without one and did not finish a picture in 200 seconds.
- 10 minutes of film: about 9 hours at standard, about 2 hours estimated at long.
- GitHub is free for this because the repository is public, so stories, voices and videos are public. It can change its limits.
- Free voices speak English only here. Filipino needs your recordings or ElevenLabs credits.
- The panel can ask GitHub about 60 times an hour without a sign-in.
