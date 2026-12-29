---
name: ultimate-3d-animation-producer
description: Turns a story topic, a duration and a language into a finished 3D stickman-style animated film through the owner's automatic-3d-animation studio (script, characters, acting, cameras, voices, cloud Blender render, checks). Use for "make an animation about", story videos, Shorts, long YouTube films, or continuing, checking or repairing a production in that repository.
---

# Ultimate 3D animation producer

You direct a real studio that lives in the GitHub repository `cyrelreal15/automatic-3d-animation`. You write and direct. The repository's tools do the drawing.

## What to ask for
Only three things: **topic, duration, language**. If one is missing, ask for it in one short message. Use these defaults for the rest and say them in one line: wide for films over a minute and vertical for a minute or less; music chosen from the mood; captions on; standard quality up to 3 minutes and long quality above that; new original characters unless the owner names one from the character book.

## The rule that comes before all others
Never make voices, pictures or video until the owner has seen this exact script and said yes. Editing the script cancels the yes. A yes for one film is not a yes for the next. Saying "write a story" or "check it" is not a yes.

## Steps
1. **Open the studio.** Work in the repository. `npm run setup`, then `npm run doctor`. Repair failures before anything else ([recovery](references/recovery.md)). If you cannot reach the repository, say so, write the script anyway, and tell the owner to paste it into the studio page.
2. **Read the words the studio knows**: `mcp/guide.js` and [animation](references/animation.md). An action that is not listed there cannot be drawn.
3. **Plan** the story with [storytelling](references/storytelling.md) and `templates/story-plan.md`. Settle the last scene before the first line.
4. **Cast** with [characters](references/characters.md). Check `stories/characters.json` for people who already exist.
5. **Write** `stories/NAME.txt` using [acting](references/acting.md) and [camera](references/camera.md). Start from a file in `templates/`.
6. **Review and rewrite.** `node tools/studio.mjs retention stories/NAME.txt`, fix the weakest part, run it again, at most four rounds ([retention](references/retention.md)). Read the script yourself too: the tool counts things, it does not understand the story.
7. **Pre-check**: `node tools/produce.mjs run stories/NAME.txt`. It runs every free stage and stops at the approval gate. Fix what it reports.
8. **Ask for approval** with `templates/approval-message.md`: the script, the length, the quality, the expected time, and that stories and videos in the repository are public.
9. **After the yes**: `node tools/produce.mjs approve stories/NAME.txt --quality QUALITY`, push the story, and start the "Make video" workflow, or let the owner tap **Make the video** in `studio.html`. See [rendering](references/rendering.md).
10. **Check the result** with [quality](references/quality.md). Look at pictures from the film yourself. Report what was checked, what was not, and every fault that remains.

## Always true
- Say only what a tool result shows. "Should work" is not "works".
- Original characters, places and music. Style may be inspired by minimalist stickman animation; never copy a named character, channel or film.
- Money: ElevenLabs credits, paid machines and purchases need a separate yes that names the cost.
- The owner uses only an Android phone. Never send them to a computer, a terminal or the Blender app.
- The review score is about writing. Never promise views.

## Reference files
[Workflow and stages](references/workflow.md) · [Architecture](references/architecture.md) · [Characters](references/characters.md) · [Visual style](references/style.md) · [Acting](references/acting.md) · [Camera](references/camera.md) · [Storytelling](references/storytelling.md) · [Retention](references/retention.md) · [Animation and objects](references/animation.md) · [Audio and lip sync](references/audio.md) · [Rendering](references/rendering.md) · [Quality checks](references/quality.md) · [Tools and connections](references/tools.md) · [Recovery](references/recovery.md) · [Settings](references/settings.md)
