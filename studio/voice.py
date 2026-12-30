"""Voices and lip sync.

Free voices: Kokoro (runs here, no account). Better acting: ElevenLabs clips made through Claude's connector
and dropped in voices/incoming. Either way each line ends as a clean 48 kHz WAV plus its mouth cues."""
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request
import wave
import zipfile
from pathlib import Path
import numpy as np
from . import acting
from .project import lines_of, text_key

HOME = Path(os.environ.get('STUDIO_MODELS', Path.home() / '.cache' / 'studio-models'))
FILES = {
    'kokoro.onnx': ('https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx', None),
    'voices.bin': ('https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin', None),
    'rhubarb.zip': ('https://github.com/DanielSWolf/rhubarb-lip-sync/releases/download/v1.13.0/Rhubarb-Lip-Sync-1.13.0-Linux.zip', None),
}
SUMS = Path(__file__).with_name('models.json')
# name -> what it suits; ids are Kokoro's own
VOICES = {'am_michael': 'warm adult man', 'am_fenrir': 'deep, tense man', 'am_puck': 'lively young man', 'am_adam': 'plain adult man', 'am_onyx': 'low, serious man', 'am_echo': 'calm young man',
          'bm_george': 'British older man', 'bm_lewis': 'British deep man', 'bm_fable': 'British storyteller', 'af_heart': 'warm young woman', 'af_bella': 'expressive woman', 'af_nicole': 'soft, whispering woman',
          'af_sarah': 'clear adult woman', 'af_sky': 'light young woman', 'af_nova': 'confident woman', 'bf_emma': 'British woman', 'bf_isabella': 'British older woman', 'bf_lily': 'British girl'}
LANG = {'en': 'en-us', 'en-gb': 'en-gb', 'es': 'es', 'fr': 'fr-fr', 'it': 'it', 'pt': 'pt-br', 'hi': 'hi'}
SR = 48000


def fetch(name):
    """Download a model once and check it against the recorded fingerprint."""
    HOME.mkdir(parents=True, exist_ok=True)
    p = HOME / name
    sums = json.loads(SUMS.read_text()) if SUMS.exists() else {}
    if not p.exists():
        t = p.with_suffix('.part')
        with urllib.request.urlopen(FILES[name][0], timeout=120) as r, open(t, 'wb') as f:
            shutil.copyfileobj(r, f)
        t.rename(p)
    if name in sums and not (HOME / (name + '.ok')).exists():
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        if h != sums[name]:
            p.unlink()
            raise RuntimeError(f'{name} does not match its recorded fingerprint, so it was deleted')
        (HOME / (name + '.ok')).write_text(h)
    return p


def rhubarb():
    d = HOME / 'rhubarb'
    if not d.exists():
        with zipfile.ZipFile(fetch('rhubarb.zip')) as z:
            for n in z.namelist():
                if n.startswith('/') or '..' in Path(n).parts:
                    raise RuntimeError('unsafe path in the lip-sync archive')
            z.extractall(d)
    exe = next(d.rglob('rhubarb'))
    exe.chmod(0o755)
    return exe


_K = None


def kokoro():
    global _K
    if _K is None:
        from kokoro_onnx import Kokoro
        _K = Kokoro(str(fetch('kokoro.onnx')), str(fetch('voices.bin')))
    return _K


# pitch in semitones, level in dB, extra pause between phrases
DELIVERY = {'happy': (.6, 1, .9), 'sad': (-.7, -2.5, 1.7), 'angry': (.3, 2.5, .7), 'fear': (.8, -1, 1.1), 'shock': (1., 2, 1.1), 'surprise': (.9, 1, .9), 'confused': (.3, 0, 1.3), 'excited': (1., 2, .7),
            'nervous': (.5, -1, 1.2), 'disappointed': (-.6, -1.5, 1.5), 'curious': (.4, 0, 1.), 'suspense': (-.5, -2, 1.7), 'confident': (-.1, .5, 1.), 'love': (-.1, -1.5, 1.4), 'neutral': (0, 0, 1.)}


def speak(text, voice, emotion='neutral', lang='en'):
    """One line with a free voice: phrase by phrase, with pauses that suit the feeling."""
    e = acting.name(emotion)
    pitch, _, gap = DELIVERY[e]
    sp = float(np.clip(voice.get('speed', 1.) * acting.EMOTIONS[e]['rate'], .6, 1.5))
    if voice.get('id', 'am_michael') not in kokoro().get_voices():
        raise ValueError(f'unknown free voice "{voice.get("id")}"')
    bits = [b for b in re.split(r'(?<=[.!?\u2026;:])\s+|\s+[\u2014-]\s+', text.strip()) if b]
    out = []
    for i, b in enumerate(bits):
        a, sr = kokoro().create(b, voice=voice.get('id', 'am_michael'), speed=sp, lang=LANG.get(lang, 'en-us'))
        out.append(np.asarray(a, float))
        if i < len(bits) - 1:
            out.append(np.zeros(int(sr * .20 * gap * (1.6 if b[-1] in '.\u2026!?' else 1))))
    return np.concatenate(out), sr, pitch + voice.get('pitch', 0)


def write_wav(path, a, sr):
    a = np.clip(np.asarray(a, float), -1, 1)
    with wave.open(str(path), 'wb') as w:
        w.setnchannels(1 if a.ndim == 1 else a.shape[1])
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((a * 32767).astype('<i2').tobytes())


def read_wav(path):
    with wave.open(str(path)) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32768
        return (a.reshape(-1, w.getnchannels()).mean(1) if w.getnchannels() > 1 else a), w.getframerate()


def clean(src, dst, pitch=0., gain=0., noisy=False):
    """Trim, remove rumble, shift pitch if asked, even out the level, 48 kHz mono."""
    f = []
    if noisy:
        f.append('afftdn=nr=10:nf=-45')
    f += ['highpass=f=65', 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.04', 'areverse', 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.10', 'areverse', f'aresample={SR}']
    if abs(pitch) > .01:
        k = 2 ** (pitch / 12)
        f += [f'asetrate={int(SR * k)}', f'aresample={SR}', f'atempo={1 / k:.5f}']
    f += ['acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120', f'loudnorm=I={-19 + gain:.1f}:TP=-3:LRA=11', f'aresample={SR}']
    r = subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', str(src), '-ac', '1', '-af', ','.join(f), '-ar', str(SR), '-c:a', 'pcm_s16le', str(dst)], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f'sound clean-up failed: {r.stderr.strip()[-300:]}')


def lipsync(wav, text, lang='en'):
    """Mouth cues from the sound itself. English uses speech recognition; other languages use sound shapes."""
    with tempfile.TemporaryDirectory() as t:
        tx = Path(t) / 'line.txt'
        tx.write_text(text, encoding='utf-8')
        cmd = [str(rhubarb()), '-q', '-f', 'json', '--extendedShapes', 'GHX', '-r', 'pocketSphinx' if lang.startswith('en') else 'phonetic', '-d', str(tx), str(wav)]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
    if r.returncode:
        raise RuntimeError(f'lip sync failed: {r.stderr.strip()[-300:]}')
    return [(round(c['start'], 3), c['value']) for c in json.loads(r.stdout)['mouthCues']]


def store(d, l, src, pitch=0., gain=0., noisy=False, engine='kokoro'):
    out = Path(d['_dir']) / 'voices'
    out.mkdir(exist_ok=True)
    w = out / f'{l["id"]}.wav'
    clean(src, w, pitch, gain, noisy)
    a, sr = read_wav(w)
    if len(a) < sr * .15 or abs(a).max() < .01:
        w.unlink()
        raise RuntimeError(f'{l["id"]}: the clip is silent or too short')
    cues = lipsync(w, l['text'], d.get('language', 'en'))
    rec = dict(id=l['id'], text=text_key(l['text']), words=l['text'], dur=round(len(a) / sr, 3), cues=cues, engine=engine)
    (out / f'{l["id"]}.json').write_text(json.dumps(rec, indent=1))
    return rec


def status(d):
    """Which lines have a clip that matches the present wording."""
    out = []
    for l in lines_of(d):
        p = Path(d['_dir']) / 'voices' / f'{l["id"]}.json'
        st = 'missing'
        if p.exists() and p.with_suffix('.wav').exists():
            st = 'ready' if json.loads(p.read_text())['text'] == text_key(l['text']) else 'words changed'
        v = voice_of(d, l['who'])
        out.append({k: l[k] for k in ('id', 'who', 'text', 'emotion')} | dict(state=st, engine=v.get('engine', 'kokoro'), voice=v.get('id')))
    return out


def voice_of(d, who):
    s = d.get('narrator', {}) if who == 'narrator' else d['characters'][who]
    return s.get('voice') or {'engine': 'kokoro', 'id': 'bm_fable' if who == 'narrator' else 'am_michael'}


def make(d, only=None, log=print):
    """Create every missing free-voice line, and take in any clips waiting in voices/incoming."""
    todo, made = [], 0
    inc = Path(d['_dir']) / 'voices' / 'incoming'
    L = {l['id']: l for l in lines_of(d)}
    for s in status(d):
        l = L[s['id']]
        if only and s['id'] not in only:
            continue
        clip = next((p for e in ('wav', 'mp3', 'm4a', 'ogg', 'flac') if (p := inc / f'{s["id"]}.{e}').exists()), None)
        if clip:
            store(d, l, clip, noisy=voice_of(d, l['who']).get('engine') == 'recording', engine=voice_of(d, l['who']).get('engine', 'import'))
            made += 1
            log(f'{s["id"]}: took in {clip.name}')
        elif s['state'] == 'ready':
            continue
        elif s['engine'] == 'kokoro':
            v = voice_of(d, l['who'])
            a, sr, pitch = speak(l['text'], v, l['emotion'], d.get('language', 'en'))
            with tempfile.NamedTemporaryFile(suffix='.wav') as t:
                write_wav(t.name, a / max(1., abs(a).max()), sr)
                store(d, l, t.name, pitch, DELIVERY[l['emotion']][1])
            made += 1
            log(f'{s["id"]}: spoken by {v.get("id")}')
        else:
            todo.append(s)
    return dict(made=made, waiting=todo)


TAGS = {'happy': 'cheerfully', 'sad': 'sad, quiet', 'angry': 'angry', 'fear': 'frightened', 'shock': 'gasps, shocked', 'surprise': 'surprised', 'confused': 'confused', 'excited': 'excited',
        'nervous': 'nervously', 'disappointed': 'disappointed, sighs', 'curious': 'curious', 'suspense': 'whispering, tense', 'confident': 'confident', 'love': 'tender, warm'}


def eleven_jobs(d):
    """Requests for the ElevenLabs connector: one take per line, with a spoken direction."""
    L = {l['id']: l for l in lines_of(d)}
    out = []
    for s in status(d):
        if s['engine'] == 'elevenlabs' and s['state'] != 'ready':
            t = TAGS.get(s['emotion'])
            out.append(dict(id=s['id'], voice_id=s['voice'], text=(f'[{t}] ' if t else '') + L[s['id']]['text'], save_as=f'voices/incoming/{s["id"]}.mp3', characters=len(L[s['id']]['text'])))
    return out
