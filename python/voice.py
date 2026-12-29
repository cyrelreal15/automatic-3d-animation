"""Free offline English voices (Kokoro, Apache 2.0). Usage: python voice.py jobs.json OUT_DIR

jobs.json: {"model": "...onnx", "voices": "...bin", "jobs": [{"id": "01", "text": "...", "voice": "af_heart", "speed": 1.0}]}
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro


def main() -> int:
    spec = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    out = Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    tts = Kokoro(spec["model"], spec["voices"])
    known = set(tts.get_voices())
    for job in spec["jobs"]:
        if job["voice"] not in known:
            raise SystemExit(f"There is no voice called {job['voice']}.")
        lang = "en-gb" if job["voice"].startswith("b") else "en-us"
        sound, rate = tts.create(job["text"], voice=job["voice"], speed=job.get("speed", 1.0), lang=lang)
        if len(sound) < rate * 0.15 or float(np.abs(sound).max()) < 0.01:
            raise SystemExit(f"Line {job['id']} came out silent.")
        # The sounds that were spoken, so the mouth can follow them.
        ipa = tts.tokenizer.phonemize(job["text"], lang)
        (out / f"{job['id']}.json").write_text(json.dumps({"ipa": ipa}, ensure_ascii=False), encoding="utf-8")
        part = out / f"{job['id']}.part.wav"
        sf.write(part, sound, rate, subtype="PCM_16")
        part.replace(out / f"{job['id']}.wav")
        print(f"VOICE {job['id']} {len(sound) / rate:.2f}s", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
