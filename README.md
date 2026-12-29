# automatic-3d-animation
Free AI-controlled cinematic 3D stickman animation studio powered by Claude, run entirely from an Android phone.

| Page | What it is for |
| --- | --- |
| [`index.html`](https://cyrelreal15.github.io/automatic-3d-animation/) | Quick editor: story to shots, edit by touch, save an MP4 on the phone |
| [`studio.html`](https://cyrelreal15.github.io/automatic-3d-animation/studio.html) | Cinematic studio: script, cast, review, filming and system status. Blender renders in the cloud |
| `classic.html` | The original first page, unchanged |

- **Phone setup, step by step:** [docs/ANDROID.md](docs/ANDROID.md)
- **What is connected, how it is tested, known limits:** [docs/SYSTEM.md](docs/SYSTEM.md)
- **What is ready and what is not:** [docs/READINESS.md](docs/READINESS.md)
- **Rules for Claude:** [CLAUDE.md](CLAUDE.md)

Nothing is filmed until the owner asks. This repository is public, so stories, voices and videos in it are public too.

```
npm run setup     install everything (Blender, Python, voices)
npm run doctor    test every part for real
npm test          automatic tests, no video
npm run check -- stories/NAME.txt   find problems before filming
npm run still -- stories/NAME.txt   draw one picture per scene, no video
npm run versions  installed and newest version of every part
npm run retention -- stories/NAME.txt   rate how well a story holds attention
npm run produce -- run stories/NAME.txt   do every free step, then wait for approval
npm run backup    save the full history and prove it restores
```

Everything is free and open source: three.js, esbuild and mp4-muxer (MIT), Blender (GPL), FFmpeg, Kokoro voices (Apache 2.0), Poppins ([OFL](assets/Poppins-LICENSE.txt)).
