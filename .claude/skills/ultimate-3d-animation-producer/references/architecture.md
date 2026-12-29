# Architecture
Everything a viewer sees is a function of the script and the time, so any machine can draw any frame.

| Part | Files |
| --- | --- |
| Reading the script | `engine/story.js` |
| Timing, staging, cameras, object plans | `engine/director.js` |
| Acting, faces, hands, walking | `engine/motion.js` |
| Mouth shapes | `engine/viseme.js` |
| Objects, throws, doors | `engine/objects.js` |
| Characters, clothes, props | `engine/character.js`, `engine/look.js` |
| Places, light, weather | `engine/sets.js` |
| Story review | `engine/retention.js` |
| Phone preview | `studio.html`, `js/cinema.js`, `engine/preview.js` |
| Blender drawing | `engine/bake.js`, `blender/render.py` |
| Music and effects | `python/music.py` |
| Joining and checking | `tools/finish.mjs`, `tools/verify.mjs`, `tools/preflight.mjs` |
| Coordinator, character book | `tools/produce.mjs`, `tools/characters.mjs` |

To add something: a prop goes in `PROPS`, a place in `PLACES` and `BUILD`, a feeling in `EMOTIONS` and `EMO`, an action in `ACTIONS`, `ACT` and `act()`. Then `npm test`, and look at still pictures. Never use `Math.random` or the clock in `engine/`.
