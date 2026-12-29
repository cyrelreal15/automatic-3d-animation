# Quality checks
**Before drawing**: `npm run check -- STORY` must show no ERROR. Read every warning.

**After drawing**: `report.json` and `tools/verify.mjs` cover format, size, frame count, sound length, black gaps, frozen or flickering pictures, silence, distortion and loudness.

**With your own eyes**: take at least one still per scene, and one at every object action. Look for hands through things, hidden faces, people inside furniture, captions over faces, wrong clothes, and light that fights the mood. The tools do not see these reliably.

Report in three groups: must fix, should fix, could be nicer. Name what was not checked. Do not write "no errors": write which checks passed.
