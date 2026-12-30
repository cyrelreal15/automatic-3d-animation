# automatic-3d-animation

Free AI-controlled cinematic 3D stickman animation studio powered by Claude.

Free, AI-directed cinematic 3D stickman animation studio, controlled from a phone. Claude writes and directs; Blender, FFmpeg and free voices do the work.

**No film is ever rendered without the owner's clear approval.** The render and export commands refuse until it is recorded.

## How to use it from a phone

1. Open the control panel (`panel.html`) and describe your story, or just tell Claude: topic, length, language.
2. Claude writes `project.json`, casts the voices, runs the checks and shows you still pictures and a time estimate.
3. You say yes. Then it renders, in Claude's workspace for short films or in `notebooks/render_on_gpu.ipynb` for long ones.

## What is inside

| Part | Files |
|---|---|
| Skeleton, reach and grip maths | `studio/skeleton.py` |
| Acting: 15 feelings, gestures, breath, blinks, gaze | `studio/acting.py` |
| 39 actions, object handling, throwing, doors, ladders | `studio/perform.py`, `studio/props.py` |
| 18 places, day, golden hour and night, weather | `studio/worlds.py` |
| Camera director | `studio/camera.py` |
| Blender models, light, materials, rendering | `studio/blend.py` |
| Voices and lip sync | `studio/voice.py` |
| Effects, room tone, music, mix | `studio/sound.py` |
| Render queue that resumes after a stop | `studio/render.py` |
| Export, subtitles, cover picture | `studio/edit.py` |
| Quality control | `studio/qa.py` |
| Beat sheets and script advice | `studio/story.py` |
| Local MCP server | `studio/mcp_server.py` |
| Phone panel and 3D preview | `panel.html`, `panel/`, `vendor/` |
| The original page, unchanged | `index.html` (offline copy in `legacy/`) |

## Commands

```
pip install -r requirements.txt     # Python 3.13; FFmpeg must be installed
python -m studio setup              # free voices and lip sync, about 210 MB, once
python -m studio doctor             # really uses every tool once
python -m studio dryrun examples/warm-mug
python -m pytest -q
```

`python -m studio --help` lists the rest. The project format guide is in the Claude skill, not in this repository.

## Limits, measured or known

- **Speed.** On a 2-processor computer without a graphics card a 1080p frame takes about 35 to 60 seconds. Ten minutes at 12 drawings a second is 7,200 frames, so that is days, not hours. Use a graphics card for long films.
- **Google Colab** has no guaranteed graphics card, no published quota, and sessions end. The notebook has not been run by its author yet; treat the first use as a test.
- **Free voices** (Kokoro) are natural but act gently: feeling comes from speed, pitch, pauses and level. There is no free Filipino voice. ElevenLabs acts better and costs credits.
- **Lip sync** uses speech recognition for English and sound shapes for other languages, which is less exact.
- **Motion capture** is not included. Movement is generated.
- **Cloth and hair** move with the body; they are not simulated.
- Quality control measures contact, sliding, framing, sound and files. It does not judge whether a scene is moving or funny. People must look.

## Safety

- The panel never asks for a password, key or token. There are no keys in this repository; a test looks for them.
- `.env`, renders, logs and approvals are ignored by Git.
- Downloaded models are checked against recorded fingerprints (`studio/models.json`).
- This repository is public: scripts saved here can be read by anyone.

Third-party parts: three.js (MIT, `vendor/three-LICENSE`), Blender (GPL), FFmpeg (LGPL/GPL), Kokoro (Apache 2.0), Rhubarb Lip Sync (MIT).
