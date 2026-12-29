# Audio and lip sync
Order of voices: the owner's recordings, then ElevenLabs (only with a yes for that cost), then the free Kokoro voices.

| Voice | Cost | Languages | Runs |
| --- | --- | --- | --- |
| Own recordings | Free | Any | `stories/voices/NAME/01.mp3`, `02.mp3` ... |
| Kokoro | Free, Apache 2.0 | English here | On the studio's machine, offline |
| ElevenLabs | Uses the account's credits | Many, Filipino included | Cloud, needs the `ELEVENLABS_API_KEY` repository secret |

- `node tools/studio.mjs lines STORY` prints the line numbers for recordings.
- Free voices supply true phonemes for the mouth. Recordings use English and Filipino spelling rules plus loudness, so pauses are right and single sounds are close but not exact.
- Free voices do not change much with feeling. Put emotion in the words, pauses and picture, or use recordings.
- Voice sits at about -14 LUFS in the final mix and music drops under it. The clean version has no music or captions.
- Music and effects are made by `python/music.py`, so there is nothing to license. Never add downloaded music without checking its licence.
