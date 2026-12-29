# Workflow and stages
`node tools/produce.mjs run STORY` walks through these in order and remembers each one in `build/projects/NAME/project.json`.

| Stage | What it does | Who decides |
| --- | --- | --- |
| project, story, script | Reads the script, rates it, refuses lines it cannot read | You rewrite; the owner may `accept` a weak score |
| cast, continuity | Compares everyone with the character book, adds new people | You |
| storyboard, scenes, places, dialogue | Writes `storyboard.json`, checks scene length and speakers | You |
| precheck | Clipping, missed grips, jumps, hidden faces, unreadable captions | Must pass |
| **approval** | Waits | **Only the owner** |
| voices | Recordings first, then ElevenLabs if agreed, then free English voices | |
| performance | Times mouths, acting, objects and cameras to the voices | Must pass |
| render | Draws in parts and keeps every finished part | |
| finish | Music, sound, editing, subtitles, checks, export | |

`status STORY` shows where it stands. Running `run` again carries on from the last finished stage. Changing the script starts again from the top, and needs a new yes.

The local coordinator draws on one machine, which suits short tests. For real films use the "Make video" workflow, which draws on many machines at once. They share the same planning, drawing and finishing code.
