"""Story help: how long each part of a film should be, and a script check for pace and audience retention."""
import re
from . import project

# share of the running time, what it must do
BEATS = [('hook', .03, 'A question, danger or impossible sight in the first 8 seconds. No greeting, no logo.'),
         ('promise', .07, 'Who it happens to, what they want, and why it matters today.'),
         ('trigger', .10, 'The event that makes going back impossible.'),
         ('first try', .15, 'The obvious plan fails and costs something. Plant clue one.'),
         ('deeper', .15, 'A new fact changes what the problem is. Plant clue two.'),
         ('turn', .10, 'Middle reversal: a person or fact is not what it seemed.'),
         ('pressure', .15, 'Time runs out, a friendship cracks. Plant clue three.'),
         ('lowest point', .08, 'Everything is lost. The quietest scene of the film.'),
         ('climax', .10, 'One hard choice, made with something planted earlier.'),
         ('ending', .07, 'The answer to the opening question, then one image or line that stays.')]


def outline(minutes, wpm=138):
    """Beat sheet with times, word budgets and shot counts."""
    T = minutes * 60
    out, t = [], 0.
    for n, k, why in BEATS:
        s = max(8., T * k) if n == 'hook' else T * k
        out.append(dict(beat=n, start=round(t), seconds=round(s), words=round(s / 60 * wpm * .78), shots=max(1, round(s / 4.6)), job=why))
        t += s
    return out


GREET = re.compile(r'^\s*(hi|hello|hey|welcome|what\'?s up|in this video|today (we|i))\b', re.I)


def lint(d, minutes=None):
    """Advice on pace, hook, variety and dialogue, with places. Advice is for judgement, not a gate."""
    shots, out = project.compile_all(d, only=set()), []
    fps = d.get('fps', 24)
    T = sum(s['dur'] for s in shots)
    say = lambda w, t: out.append(dict(where=w, advice=t))
    lines = [(s, l) for s in shots for l in s['lines']]
    if minutes and abs(T / 60 - minutes) > minutes * .12:
        say('film', f'runs {T / 60:.1f} minutes, the target is {minutes:g}')
    if not lines or lines[0][0]['start'] + lines[0][1]['t0'] > 5:
        say('opening', 'nobody speaks in the first 5 seconds; make sure the picture alone raises a question')
    if lines and GREET.match(lines[0][1]['text']):
        say(lines[0][0]['id'], 'the film opens with a greeting; start inside the story')
    if lines and not any(re.search(r"[?!\u2026]|never|nobody|secret|dead|gone|only|until|wrong", l['text'], re.I) for s, l in lines if s['start'] + l['t0'] < 15):
        say('opening', 'no question, danger or surprise in the first 15 seconds')
    run = 0.
    for s in shots:
        if s['dur'] > 11:
            say(s['id'], f'shot lasts {s["dur"]:.0f}s; split it or change the angle')
        run = run + s['dur'] if not s['lines'] else 0
        if run > 14:
            say(s['id'], f'{run:.0f}s without a word; cut it or give it a clear event')
            run = 0
    last, n = None, 0
    for s, l in lines:
        w = len(l['text'].split())
        if w > 32:
            say(l['id'], f'{w} words in one line; break it up')
        n = n + 1 if l['who'] == last else 1
        last = l['who']
        if n == 5 and last != 'narrator':
            say(l['id'], f'{last} speaks five lines in a row; let somebody react')
    seen = {}
    for s, l in lines:
        k = re.sub(r'\W+', ' ', l['text'].lower()).strip()
        if k in seen and len(k.split()) > 3:
            say(l['id'], f'repeats {seen[k]} word for word')
        seen.setdefault(k, l['id'])
    places = {}
    for sc in d['scenes']:
        k = (sc['place'], sc.get('time', 'day'), sc.get('weather', 'clear'))
        places[k] = places.get(k, 0) + sum(s['dur'] for s in shots if s['scene'] == sc['id'])
    for k, v in places.items():
        if v > 150 and v > T * .4:
            say(k[0], f'{v / 60:.1f} minutes in the same place; move, or change the hour or weather')
    emo = [l['emotion'] for _, l in lines]
    if len(emo) > 12 and max(emo.count(e) for e in set(emo)) > len(emo) * .55:
        say('film', f'{max(set(emo), key=emo.count)} is used for more than half of the lines; vary the feeling')
    act = sum(1 for sc in d['scenes'] for sh in sc['shots'] if sh.get('do'))
    if act < len(shots) * .3:
        say('film', f'only {act} of {len(shots)} shots have an action; give people something to do')
    return dict(seconds=round(T, 1), shots=len(shots), words=sum(len(l['text'].split()) for _, l in lines), average_shot=round(T / max(1, len(shots)), 1), advice=out)
