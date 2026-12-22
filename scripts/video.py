"""Cut the recorded frames into submission/video.mp4: speeds, captions, and sound made from the recorded shaking.
The caption font g.ttf is the Geologica woff2 of the app, saved as TTF with fontTools."""
import bisect, json, subprocess, sys, wave
from pathlib import Path
import imageio_ffmpeg, numpy as np
from PIL import Image, ImageDraw, ImageFont
R = Path(__file__).resolve().parent.parent; W = R / 'submission/work'; L = json.loads((W / 'log.json').read_text()); M = dict(L['marks']); FPS, SR = 30, 44100
names = [n for n, _ in L['marks']]; seg, out = [], 0.0
SPEED = {'search': (M['found'] - M['search']) / 6.5, 'checks': 1.35, 'open': 1.0}
for a, b in zip(names, names[1:]):
    s = SPEED.get(a, 1.0); seg.append((out, out + (M[b] - M[a]) / s, M[a], s)); out += (M[b] - M[a]) / s
at = lambda src: next(o + (src - a) / s for (o, e, a, s) in seg if a <= src <= a + (e - o) * s + 1e-6)
O = {n: at(M[n]) for n in names}; T = out; print('length', round(T, 1), {k: round(v, 1) for k, v in O.items()})
S = O['shake']
CAP = [(0, S + 3, 'What Falls shakes a model of your room with recorded earthquakes.'), (S + 3, S + 11, 'It is for anyone who lives where the ground can shake.'), (S + 11, O['after'], 'Recorded in Darfield, New Zealand, 2010. The bookcase tips over and books land on the bed.'),
  (O['after'], O['all'], 'Tokyo Fire Department: furniture causes about 30 to 50% of injuries in recent earthquakes.'), (O['all'], O['all'] + 9, 'One shake can be luck. So the tool runs 48: other recordings, directions, friction, weights.'), (O['all'] + 9, O['count'], 'Red frame: something heavy hits the bed, or the way out is blocked.'), (O['count'], O['search'], '16 of 48 shakes end badly. Choose any square to watch that shake.'),
  (O['search'], O['found'], f'Now it tries every simple fix on the same shakes. (Sped up {SPEED["search"]:.0f} times)'), (O['found'], O['found'] + 6.5, 'Four fixes together: 16 bad shakes become 1. On 48 new shakes, 14 become 2.'), (O['found'] + 6.5, O['compare'], 'Each fix is ranked by the shakes it prevents, with a range and a link to official advice.'),
  (O['compare'], O['edit'], 'Before and after, in the same earthquake.'), (O['edit'], O['drag'], 'Set up your own room: real sizes, what is loaded where, brackets, metric or imperial.'), (O['drag'], O['how'], 'Drag furniture to a new place.'),
  (O['how'], O['checks'] + 7, 'The physics is checked against theory, live in your browser.'), (O['checks'] + 7, O['end'], 'Engine and Housner’s 1963 rocking equation agree on 383 of 432 shaken blocks.'), (O['end'], T, 'What Falls. An educational estimate, not an engineering assessment. Free, private, works offline.')]
font = ImageFont.truetype(str(W / 'g.ttf'), 36); font.set_variation_by_axes([350])
strips = []
for a, b, t in CAP:
    i = Image.new('RGB', (1920, 120), '#0c2a22'); d = ImageDraw.Draw(i); w = d.textlength(t, font=font); assert w < 1850, (t, w); d.text(((1920 - w) / 2, 60), t, font=font, fill='#ffffff', anchor='lm'); strips.append((a, b, i)); assert b - a > 2, t
# sound: noise shaped by the recorded acceleration, and a thud at every hard hit
idx = json.loads((R / 'public/data/motions.json').read_text()); raw = np.frombuffer((R / 'public/data/motions.bin').read_bytes(), dtype='<i2'); rec = {r['id']: r for r in idx['records']}; rng = np.random.default_rng(1)
snd = np.zeros(int((T + 1) * SR)); n = len(snd); f = np.fft.rfftfreq(n, 1 / SR); sp = np.fft.rfft(rng.normal(size=n)) / np.sqrt(1 + (f / 60) ** 4) * (f > 25); rumble = np.fft.irfft(sp, n); rumble /= np.abs(rumble).max()
for src, p in L['plays']:
    r = rec[p['rec']]; off = r['offset'] // 2; ch = raw[off:off + 2 * r['n']].reshape(2, r['n']) * r['accScale'] * p['scale']
    env = np.convolve(np.hypot(*ch), np.ones(15) / 15, 'same'); o0 = at(src); t = np.arange(int((p['end'] - p['t']) * SR)) / SR; k = int(o0 * SR); e = np.interp(p['t'] + t, np.arange(r['n']) / 50, env, right=0); m = min(len(t), n - k); snd[k:k + m] += 1.1 * rumble[k:k + m] * e[:m]
    for h in p['hits']:
        j = int((o0 + h - p['t']) * SR); q = np.arange(int(.5 * SR)) / SR; snd[j:j + len(q)] += .5 * np.sin(2 * np.pi * (48 * q + 14 * (1 - np.exp(-q * 18)))) * np.exp(-q * 11)
snd = np.tanh(snd * 1.2) * .8
with wave.open(str(W / 's.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((snd * 32000).astype('<i2').tobytes())
ts = [t for _, t in L['frames']]; ff = subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(), '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1920x1080', '-r', str(FPS), '-i', '-', '-i', str(W / 's.wav'), '-shortest', '-c:v', 'libx264', '-threads', '4', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(R / 'submission/video.mp4')], stdin=subprocess.PIPE)
last, img = -1, None
for i in range(int(T * FPS)):
    t = i / FPS; o, e, a, s = next(x for x in seg if x[0] <= t < x[1] + 1e-6); j = max(0, bisect.bisect_right(ts, a + (t - o) * s) - 1); cap = next((c for c in strips if c[0] <= t < c[1]), strips[-1])
    if j != last: img = Image.open(W / 'f' / L['frames'][j][0]).convert('RGB'); last = j
    c = Image.new('RGB', (1920, 1080)); c.paste(img if img.size == (1920, 960) else img.resize((1920, 960)), (0, 0)); c.paste(cap[2], (0, 960)); ff.stdin.write(c.tobytes())
ff.stdin.close(); sys.exit(ff.wait())
