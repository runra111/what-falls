"""Download open strong-motion records and turn them into one small file for the browser.

Sources and licences are listed in docs/SOURCES.md:
  * GeoNet (New Zealand) processed Vol2 accelerograms, 50 Hz.
  * INGV (Italy), SCEDC (Southern California) and EarthScope (USGS stations in Alaska): raw accelerometer
    waveforms over FDSN web services, 100 or 200 Hz.

For every record: read three components, remove the mean, band-pass, cut to the strong part of the shaking
(Arias intensity 0.5-97 %, plus margins, at most 32 s), rotate to true east/north, integrate to
displacement for display, and store at 50 Hz as int16.

    python -m venv .venv && .venv/Scripts/python -m pip install obspy
    .venv/Scripts/python scripts/prepare_motions.py
"""
import json, math, re, sys, urllib.request
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfiltfilt, resample_poly, detrend

ROOT = Path(__file__).resolve().parent.parent
RAW, OUT = ROOT / 'data-raw', ROOT / 'public' / 'data'
G, FS = 9.80665, 50
S3 = 'https://geonet-open-data.s3-ap-southeast-2.amazonaws.com/seismic-products/strong-motion/volume-products/'
DARF = S3 + '2010/09_Darfield_mainshock_extended_pass_band/Vol2/data/'
CHCH = S3 + '2011/02_Christchurch_mainshock_extended_pass_band/Vol2/data/'
KAIK = S3 + '2016/11_Nov/2016-11-13_110256/Vol2/data/'
EVENTS = {
    'darfield': dict(name='Darfield', country='New Zealand', date='2010-09-04', mw=7.1, source='GeoNet'),
    'christchurch': dict(name='Christchurch', country='New Zealand', date='2011-02-22', mw=6.2, source='GeoNet'),
    'kaikoura': dict(name='Kaikoura', country='New Zealand', date='2016-11-14', mw=7.8, source='GeoNet'),
    'norcia': dict(name='Norcia', country='Italy', date='2016-10-30', mw=6.5, source='INGV'),
    'anchorage': dict(name='Anchorage', country='Alaska, USA', date='2018-11-30', mw=7.1, source='USGS / EarthScope'),
    'ridgecrest': dict(name='Ridgecrest', country='California, USA', date='2019-07-05', mw=7.1, source='SCEDC'),
}
NZ = [('darfield', DARF, 'HORC'), ('darfield', DARF, 'GDLC'), ('christchurch', CHCH, 'CCCC'), ('christchurch', CHCH, 'REHS'),
      ('kaikoura', KAIK, 'KEKS'), ('kaikoura', KAIK, 'WDFS')]
INGV = 'https://webservices.ingv.it/fdsnws/dataselect/1/query?'
SCEDC = 'https://service.scedc.caltech.edu/fdsnws/dataselect/1/query?'
ESCOPE = 'https://service.earthscope.org/fdsnws/dataselect/1/query?'
# event, service, network, station, window, counts per m/s^2 for E, N, Z (from each network's station metadata)
FDSN = [
    ('norcia', INGV, 'IV', 'T1299', '2016-10-30T06:40:00', '2016-10-30T06:43:00', (321707, 321707, 321707)),
    ('norcia', INGV, '3A', 'MZ04', '2016-10-30T06:40:00', '2016-10-30T06:43:00', (850221, 850221, 850221)),
    ('ridgecrest', SCEDC, 'CI', 'CCC', '2019-07-06T03:19:30', '2019-07-06T03:22:00', (213979.64, 214321.79, 213808.57)),
    ('ridgecrest', SCEDC, 'CI', 'CLC', '2019-07-06T03:19:30', '2019-07-06T03:22:00', (213945, 213809, 213740)),
    ('anchorage', ESCOPE, 'NP', '8027', '2018-11-30T17:29:20', '2018-11-30T17:32:00', (213883, 213883, 213883)),
    ('anchorage', ESCOPE, 'NP', '8036', '2018-11-30T17:29:20', '2018-11-30T17:32:00', (214244, 214244, 214244)),
]


def fetch(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print('GET', url)
        urllib.request.urlretrieve(url, path)
    return path


def listing(url):
    page = urllib.request.urlopen(url.replace(S3, 'https://data.geonet.org.nz/v1/data/seismic-products/strong-motion/volume-products/')).read().decode()
    return re.findall(r'https://geonet-open-data[^"]+V2A', page)


def azimuth(label):
    """'N63E' -> 63, 'S26W' -> 206, 'W' -> 270, 'UP' -> None."""
    t = label.upper()
    if t.startswith('UP'):
        return None
    m = re.fullmatch(r'([NS])(\d+)([EW])', t)
    if not m:
        return dict(N=0, E=90, S=180, W=270)[t]
    ns, a, ew = m[1], int(m[2]), m[3]
    base = a if ew == 'E' else -a
    return (base if ns == 'N' else 180 - base) % 360


def read_v2a(path):
    lines = path.read_text(errors='replace').splitlines()
    comps, i, dt = {}, 0, 0.02
    while i < len(lines):
        if lines[i].startswith(('Corrected accelerogram', 'Uncorrected')):
            head = lines[i:i + 16]
            dt = float(re.search(r'at\s+([\d.]+)\s*sec', '\n'.join(head))[1])
            label = next(l for l in head if l.startswith('Component')).split()[1]
            ints = [int(v) for l in lines[i + 16:i + 20] for v in l.split()]
            n = ints[33]                       # samples of acceleration
            per_line, need = 10, n
            j, vals = i + 26, []
            while len(vals) < need:
                l = lines[j]; vals += [float(l[k:k + 8]) for k in range(0, len(l.rstrip()), 8)]; j += 1
            comps[label] = np.array(vals[:n]) / 1000 / G
            i = j
        else:
            i += 1
    return comps, dt


def to_enz(comps):
    n = min(len(v) for v in comps.values())
    e, nn, z = np.zeros(n), np.zeros(n), np.zeros(n)
    for lab, v in comps.items():
        az = azimuth(lab); v = v[:n]
        if az is None:
            z = v
        else:
            e = e + v * math.sin(math.radians(az)); nn = nn + v * math.cos(math.radians(az))
    return np.stack([e, nn, z])


def finish(enz, fs):
    enz = enz - enz.mean(axis=1, keepdims=True)
    enz = sosfiltfilt(butter(4, [0.1, 22], 'bandpass', fs=fs, output='sos'), enz, axis=1)
    if fs != FS:
        enz = resample_poly(enz, FS, int(fs), axis=1)
    ar = np.cumsum(enz[0] ** 2 + enz[1] ** 2); ar /= ar[-1]
    a, b = np.searchsorted(ar, .005), np.searchsorted(ar, .97)
    a, b = max(0, a - FS), min(enz.shape[1], b + 2 * FS)
    pk = np.argmax(np.hypot(enz[0], enz[1]))
    if b - a > 32 * FS:                         # keep the 32 s window that carries the most energy
        w = 32 * FS; c = np.concatenate([[0], ar])
        starts = np.arange(a, b - w); a = int(starts[np.argmax(c[starts + w] - c[starts])]); b = a + w
    x = enz[:, a:b].copy()
    k = FS // 2; ramp = .5 - .5 * np.cos(np.pi * np.arange(k) / k)
    x[:, :k] *= ramp; x[:, -k:] *= ramp[::-1]
    hp = butter(2, 0.12, 'highpass', fs=FS, output='sos')
    pad = 20 * FS; y = np.pad(x, ((0, 0), (pad, pad)))
    vel = sosfiltfilt(hp, np.cumsum(y, axis=1) * G / FS, axis=1)
    dis = sosfiltfilt(hp, np.cumsum(vel, axis=1) / FS, axis=1)[:, pad:-pad]
    env = np.ones(dis.shape[1]); env[:k] = ramp; env[-k:] = ramp[::-1]
    return x, dis * env


def main():
    recs = []
    lists = {}
    for ev, base, st in NZ:
        lists.setdefault(base, None)
        p = RAW / 'geonet' / f'{ev}-{st}.V2A'
        if not p.exists():
            lists[base] = lists[base] or listing(base)
            fetch(next(u for u in lists[base] if re.search(rf'_{st}(_20)?\.V2A$', u)), p)
        comps, dt = read_v2a(p)
        a, d = finish(to_enz(comps), round(1 / dt))
        recs.append((ev, st, a, d))
    import obspy
    for ev, svc, net, st, t0, t1, sens in FDSN:
        loc = '&loc=--' if net == 'NP' else ''
        p = fetch(f'{svc}net={net}&sta={st}{loc}&cha=HNE,HNN,HNZ&starttime={t0}&endtime={t1}', RAW / 'fdsn' / f'{net}-{st}.mseed')
        s = obspy.read(str(p)); s.merge(fill_value='interpolate')
        s.trim(max(t.stats.starttime for t in s), min(t.stats.endtime for t in s))
        tr = [s.select(channel='HN' + c)[0] for c in 'ENZ']; n = min(len(t.data) for t in tr)
        a, d = finish(np.stack([t.data[:n].astype(float) / k / G for t, k in zip(tr, sens)]), int(round(tr[0].stats.sampling_rate)))
        recs.append((ev, st, a, d))
    blob, meta, off = [], [], 0
    for ev, st, a, d in recs:
        n = a.shape[1]; sa = np.abs(a).max() / 32000; sd = np.abs(d).max() / 32000
        blob += [np.round(a / sa).astype('<i2').tobytes(), np.round(d / sd).astype('<i2').tobytes()]
        pga = float(np.sqrt(np.abs(a[0]).max() * np.abs(a[1]).max()))
        meta.append(dict(id=f'{ev}-{st}', event=ev, station=st, n=n, offset=off, accScale=sa, dispScale=sd,
                         pga=round(pga, 5), pgaV=round(float(np.abs(a[2]).max()), 5),
                         pgd=round(float(np.hypot(d[0], d[1]).max()), 4)))
        off += n * 6 * 2
        print(f'{ev:13s}{st}  {n / FS:5.1f} s  PGA {pga:.3f} g (geometric mean)  vertical {np.abs(a[2]).max():.3f} g  PGD {meta[-1]["pgd"] * 100:.1f} cm')
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'motions.bin').write_bytes(b''.join(blob))
    (OUT / 'motions.json').write_text(json.dumps(dict(fs=FS, layout='int16 LE: accE,accN,accZ (g), dispE,dispN,dispZ (m); multiply by scale',
                                                      events=EVENTS, records=meta), indent=1))
    print('bytes', off)


if __name__ == '__main__':
    main()
