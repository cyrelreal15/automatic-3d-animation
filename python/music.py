"""Makes original background music and place sounds for a plan. Usage: python music.py plan.json OUT_DIR

Everything is synthesised here, so there are no samples and nothing to license.
"""
from __future__ import annotations

import json
import sys
import wave
from pathlib import Path

import numpy as np

SR = 48000
MOODS = {  # tempo, chords as semitones from A2, melody chance
    "sad": (62, [[0, 7, 12, 15], [-4, 3, 8, 12], [3, 10, 15, 19], [-2, 5, 10, 14]], 0.55),
    "hopeful": (74, [[3, 10, 15, 19], [-2, 5, 10, 14], [0, 7, 12, 15], [-4, 3, 8, 12]], 0.65),
    "calm": (68, [[3, 10, 15, 19], [8, 15, 20, 24], [0, 7, 12, 15], [-2, 5, 10, 14]], 0.5),
    "happy": (104, [[3, 10, 15, 19], [8, 15, 20, 24], [-2, 5, 10, 14], [3, 10, 15, 22]], 0.8),
    "tense": (80, [[0, 7, 12, 13], [0, 6, 12, 15], [-4, 3, 8, 11], [-1, 5, 11, 14]], 0.25),
}


def hz(semi: float) -> float:
    return 110.0 * 2 ** (semi / 12)


def note(freq: float, dur: float, kind: str) -> np.ndarray:
    t = np.arange(int(dur * SR)) / SR
    if kind == "piano":
        w = sum(np.sin(2 * np.pi * freq * k * (1 + 0.0004 * k * k) * t) * np.exp(-t * (1.5 + 1.1 * k)) / k**1.5 for k in range(1, 7))
        return w * np.minimum(1, t / 0.006) * np.minimum(1, (dur - t) / 0.08)
    w = sum(np.sin(2 * np.pi * freq * d * k * t + k) / k**2.1 for k in (1, 2, 3) for d in (0.997, 1.0, 1.0035))
    env = np.minimum(1, t / (dur * 0.35)) * np.minimum(1, (dur - t) / (dur * 0.35))
    return w * env / 3


def put(buf: np.ndarray, at: float, x: np.ndarray, gain: float, pan: float = 0.0) -> None:
    i = int(at * SR)
    x = x[: max(0, len(buf) - i)]
    buf[i : i + len(x), 0] += x * gain * (1 - max(0, pan))
    buf[i : i + len(x), 1] += x * gain * (1 + min(0, pan))


def reverb(x: np.ndarray, rng: np.random.Generator, secs: float = 1.8, mix: float = 0.25) -> np.ndarray:
    n = int(secs * SR)
    size = 1 << int(np.ceil(np.log2(len(x) + n)))
    out = x.copy()
    for c in (0, 1):
        ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * 3.4)
        ir /= np.sqrt((ir**2).sum())
        out[:, c] += mix * np.fft.irfft(np.fft.rfft(x[:, c], size) * np.fft.rfft(ir, size), size)[: len(x)]
    return out


def music(mood: str, dur: float, rng: np.random.Generator) -> np.ndarray:
    bpm, chords, chance = MOODS[mood]
    beat, buf, t, bar = 60 / bpm, np.zeros((int(dur * SR) + 1, 2)), 0.0, 0
    while t < dur:
        ch, length = chords[bar % 4], beat * 4
        for k, s in enumerate(ch):
            put(buf, t, note(hz(s + 12), length * 1.25, "pad"), 0.05, (k - 1.5) * 0.25)
        put(buf, t, note(hz(ch[0]), length, "piano"), 0.16)
        for i in range(8):
            put(buf, t + i * beat / 2, note(hz(ch[[0, 1, 2, 3, 2, 1, 2, 3][i]] + 12), beat * 1.8, "piano"), 0.07 * rng.uniform(0.8, 1.1), 0.2)
            if bar >= 1 and i % 2 == 0 and rng.random() < chance:
                put(buf, t + i * beat / 2, note(hz(int(rng.choice(ch[1:])) + 24), beat * 2.4, "piano"), 0.075, -0.2)
        t, bar = t + length, bar + 1
    return reverb(buf, rng)


def band(x: np.ndarray, lo: float, hi: float) -> np.ndarray:
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * ((f > lo) & (f < hi)) / np.sqrt(1 + (f / max(hi / 3, 1)) ** 2), len(x))


def ambience(scene: dict, dur: float, rng: np.random.Generator) -> np.ndarray:
    n = max(1, int(dur * SR))
    t, out = np.arange(n) / SR, np.zeros(n)
    noise = rng.standard_normal(n)

    def level(x, rms):
        return x * rms / (np.sqrt((x**2).mean()) + 1e-9)

    place, time = scene["place"], scene["time"]
    outdoor = place in {"street", "farm", "beach", "market", "store", "park", "city", "snow", "construction", "forest", "rooftop", "cemetery", "underwater", "kubo"}
    if time == "rain":
        out += level(band(noise, 500, 9000), 0.03 if outdoor else 0.013)
    if place in {"beach", "underwater"}:
        out += level(band(noise, 60, 1800) * (0.35 + 0.65 * np.sin(np.pi * t / 5.5) ** 2), 0.03)
    if place in {"market", "city", "street", "airport", "school"}:
        out += level(band(noise, 90, 700) * (0.8 + 0.2 * np.sin(t * 1.3)), 0.009)
    if place == "snow":
        out += level(band(noise, 150, 900) * (0.5 + 0.5 * np.sin(t * 0.7) ** 2), 0.014)
    if outdoor and time == "night" and place != "snow":
        out += 0.006 * np.sin(2 * np.pi * 4300 * t) * (np.sin(2 * np.pi * 27 * t) > 0.2) * (np.sin(2 * np.pi * 0.9 * t) > -0.2)
    if outdoor and time in {"morning", "day"} and place in {"farm", "park", "forest", "kubo", "cemetery"}:
        for at in np.arange(0.4, max(0.5, dur - 0.5), 1.7):
            i, m = int((at + rng.uniform(0, 0.9)) * SR), int(0.13 * SR)
            u, f = np.arange(m) / SR, rng.uniform(2600, 3900)
            for k in range(int(rng.integers(1, 4))):
                j = i + int(k * 0.17 * SR)
                if j + m < n:
                    out[j : j + m] += 0.009 * np.sin(2 * np.pi * (f + 900 * np.sin(u * 32)) * u) * np.sin(np.pi * u / 0.13)
    fade = np.minimum(1, np.minimum(t, dur - t) / 0.25)
    return out * np.clip(fade, 0, 1)


def steps(buf: np.ndarray, plan: dict, rng: np.random.Generator) -> None:
    for s in plan["scenes"]:
        for name, p in s["people"].items():
            size = plan["looks"][name]["size"]
            for b in p["beats"]:
                if not b.get("path"):
                    continue
                run, (a, c) = b["moving"] == "run", b["path"]
                dist = float(np.hypot(c[0] - a[0], c[1] - a[1]))
                gap = (1.62 if run else 0.98) * size / 2 / (dist / b["t1"])
                for at in np.arange(b["start"] + gap / 2, b["start"] + b["t1"], gap):
                    m = int(0.09 * SR)
                    u = np.arange(m) / SR
                    thud = np.sin(2 * np.pi * 95 * u) * np.exp(-u * 60) + 0.25 * band(rng.standard_normal(m), 400, 3000) * np.exp(-u * 75)
                    put(buf, float(at), thud, 0.09 if run else 0.055)


def save(path: Path, x: np.ndarray) -> None:
    x = np.clip(x, -1, 1)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((x * 32767).astype("<i2").tobytes())


def main() -> int:
    plan, out = json.loads(Path(sys.argv[1]).read_text()), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    rng, dur = np.random.default_rng(sum(map(ord, plan["slug"]))), plan["duration"]
    fx = np.zeros((int(dur * SR) + 1, 2))
    for s in plan["scenes"]:
        put(fx, s["start"], ambience(s, s["end"] - s["start"], rng), 1.0)
    steps(fx, plan, rng)
    save(out / "effects.wav", fx)
    mood = plan["music"]
    mu = np.zeros_like(fx) if mood == "none" else music(mood if mood in MOODS else "calm", dur, rng)[: len(fx)]
    peak = np.abs(mu).max()
    if peak > 0:
        t = np.arange(len(mu)) / SR
        mu = mu / peak * 0.5 * np.clip(np.minimum(t / 1.0, (dur - t) / 2.0), 0, 1)[:, None]
    save(out / "music.wav", mu)
    return 0


if __name__ == "__main__":
    sys.exit(main())
