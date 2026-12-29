# automatic-3d-animation
Free AI-controlled cinematic 3D stickman animation studio powered by Claude.

**Open it on your phone:** https://cyrelreal15.github.io/automatic-3d-animation/
In Chrome, use ⋮ → *Add to Home screen* to install it. After the first visit it also works offline.

## Make a film
1. **Story**: write in Tagalog, English or both, then tap **Make film**. Places, acting, emotions and cameras are chosen for you.
2. Tap any shot in the strip to change its **Scene**, **People**, **Camera** or **Words**.
3. In **Words**, add an ElevenLabs voice file if you want lip movement that follows the real voice.
4. **Export** saves a 1080×1920, 30 fps MP4. Turn captions off for a clean version to finish in CapCut.

### Script format
```
[Beach, sunset, rain]                 a new place, with optional time and weather
Tatay Ben (happy): Anak, kumain ka na.   someone speaks, with optional emotion or action
Niyakap ni Mia si Tatay Ben.          narration; action words become acting
```

### Let Claude write it
**Story → Write it with Claude** copies a request that lists everything the studio can do. Paste it into any Claude chat, then paste the answer back. No API key or payment is needed.

## What is inside
| File | Job |
| --- | --- |
| `index.html`, `css/studio.css` | Phone interface |
| `js/app.js` | Editing, playback, touch, undo, autosave |
| `js/script.js` | Automatic director: story text → shots |
| `js/figure.js` | Characters, 28 actions, faces, outfits, props |
| `js/places.js` | 16 locations, each with many layouts |
| `js/stage.js` | Light, weather, cameras, captions |
| `js/export.js` | Frame-by-frame MP4 export |
| `js/data.js` | All option lists and project checking |
| `classic.html` | The original first version, unchanged |

Everything is free and open: [three.js](https://threejs.org) and [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) (both MIT) are included in `vendor/`. There is no build step and no server.

## For developers
`npm install && npm test` runs the logic tests. `npm run test:phone` drives the app in an Android-sized Chrome and checks a real exported video (needs Playwright for Python, Chrome and ffmpeg). `npm start` serves it at localhost:8000.
