"""Cut game-ready sounds out of CC0 recordings.

Sources (both CC0):
  FFL = Free Firearm Sound Library (Ben Jaszczak et al.), mirror github.com/buddingmonkey/FreeFirearmsSFXLibrary
  KEN = Kenney Impact Sounds + RPG Audio (kenney.nl)
Usage: python3 tools/sfx-prep.py <FFL dir> <Kenney ogg dir> <out dir>
Shots: each take is cut at its onset, trimmed to a tail length, faded, peak-normalised, mono mp3.
"""
import numpy as np, subprocess, sys, os, json

SR = 44100
FFL, KEN, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(OUT, exist_ok=True)

def load(p):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32).copy()

def env_db(x, ms=3):
    win = max(1, int(ms / 1000 * SR))
    e = np.sqrt(np.convolve(x ** 2, np.ones(win) / win, 'same'))
    return 20 * np.log10(e + 1e-9)

def takes(x, rel=12, floor=30, gap=0.3):
    """Onsets: the level jumps to within `rel` dB of the loudest point after `gap` s below `floor` dB under it."""
    db = env_db(x); pk = db.max(); out = []; quiet = gap; step = int(0.001 * SR); armed = False; rise = 0
    for i in range(0, len(db), step):
        if db[i] < pk - floor:
            quiet += 0.001; armed = False
            continue
        if quiet >= gap: armed = True; rise = i
        quiet = 0
        if armed and db[i] > pk - rel:
            out.append(max(0, rise - int(0.002 * SR))); armed = False
    return out

def write(name, y, peak_db=-1.0):
    y = y / (np.abs(y).max() + 1e-9) * 10 ** (peak_db / 20)
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '112k', os.path.join(OUT, name + '.mp3')], input=y.astype(np.float32).tobytes(), check=True)

def fade(y, start_frac=0.35):
    n = len(y); k = int(n * start_frac)
    y[n - k:] *= np.linspace(1, 0, k) ** 2
    y[:32] *= np.linspace(0, 1, 32)
    return y

manifest = {}
def add(key, name):
    manifest.setdefault(key, []).append(name)

# gunshots: game gun -> (near file, mid file, tail seconds)
SHOTS = {
    'ak47': ('AK-47/C_28P', 'AK-47/C_31P', 1.7),
    'm4': ('AR-15/D_32P', 'AR-15/D_24P', 1.5),
    'scar': ('SKS/U_14P', 'SKS/U_19P', 1.7),
    'awm': ('Tikka/W_29P', 'Tikka/W_24P', 2.4),
    'm870': ('Nova/O_21P', 'Nova/O_17P', 2.0),
    'mp5': ('Carl Gustav M45/G_31P', 'Carl Gustav M45/G_20P', 1.2),
    'mp9': ('PPSh/P_30P', 'PPSh/P_16P', 1.2),
    'glock': ('Walther PPQ/X_39P', 'Walther PPQ/X_31P', 1.3),
    'beretta': ('Bersa/F_47P', 'Bersa/F_41P', 1.3),
    'deagle': ('1911/A_42P', '1911/A_34P', 1.8),
}
for gun, (near, mid, tail) in SHOTS.items():
    for kind, f, n in (('near', near, 3), ('far', mid, 2)):
        x = load(os.path.join(FFL, 'Prepared SFX', f + '.wav'))
        on = takes(x)
        if not on: on = [int(np.argmax(np.abs(x))) - int(0.003 * SR)]
        for k, o in enumerate(on[:n]):
            y = x[max(0, o): o + int(tail * SR)].copy()
            nm = f'{gun}_{kind}{k}'
            write(nm, fade(y)); add(f'{gun}.{kind}', nm)
        print(gun, kind, len(on), 'takes')

# gun handling: (key, file, max seconds)
HANDLING = [
    ('rifle.magout', 'AK-47/C_11', 0.9), ('rifle.magin', 'AK-47/C_10', 0.9), ('rifle.boltback', 'AK-47/C_0', 0.6), ('rifle.boltfwd', 'AK-47/C_1', 0.6),
    ('ar.magout', 'AR-15/D_5', 0.9), ('ar.magin', 'AR-15/D_4', 0.9), ('ar.rack', 'AR-15/D_14', 1.0), ('ar.drop', 'AR-15/D_13', 0.6),
    ('pistol.magout', 'Walther PPQ/X_5', 0.8), ('pistol.magin', 'Walther PPQ/X_4', 0.8), ('pistol.slide', 'Walther PPQ/X_15', 0.6), ('pistol.rack', 'Walther PPQ/X_8', 0.6),
    ('pump.cycle', 'Nova/O_6', 1.0), ('pump.shell', 'Nova/O_7', 0.7),
    ('bolt.back', 'Tikka/W_9', 0.8), ('bolt.fwd', 'Tikka/W_12', 0.8),
    ('smg.magout', 'Carl Gustav M45_Swedish K/G_9', 0.8), ('smg.magin', 'Carl Gustav M45_Swedish K/G_8', 0.8), ('smg.bolt', 'Carl Gustav M45_Swedish K/G_10', 0.7),
    ('dry', 'AK-47/C_7', 0.4),
]
for key, f, mx in HANDLING:
    x = load(os.path.join(FFL, 'Master Tracks', f + '.wav'))
    d0 = env_db(x, 2)
    on = [max(0, int(np.argmax(d0 > d0.max() - 25)) - int(0.004 * SR))]
    for k, o in enumerate(on):
        db = env_db(x[o:o + int(mx * SR)], 10); pk = db.max()
        # end where it stays 45 dB down for 80 ms
        end = len(db); run = 0
        for i in range(0, len(db), 44):
            run = run + 44 if db[i] < pk - 45 else 0
            if run > int(0.08 * SR): end = i; break
        y = x[o: o + end].copy()
        nm = key.replace('.', '_') + str(k)
        write(nm, fade(y, 0.2), -3); add(key, nm)
    print(key, len(on), 'takes')

# Kenney: footsteps, impacts, knife (already cut, just re-encode)
KEN_MAP = {
    'step.stone': 'footstep_concrete_00', 'step.wood': 'footstep_wood_00', 'step.sand': 'footstep_snow_00', 'step.grass': 'footstep_grass_00',
    'hit.stone': 'impactMining_00', 'hit.wood': 'impactPlank_medium_00', 'hit.metal': 'impactMetal_medium_00', 'hit.metalLight': 'impactMetal_light_00',
    'hit.glass': 'impactGlass_medium_00', 'hit.body': 'impactSoft_heavy_00', 'hit.punch': 'impactPunch_heavy_00', 'hit.tin': 'impactTin_medium_00',
    'knife.draw': 'drawKnife', 'knife.slice': 'knifeSlice', 'swing': 'woosh', 'cloth': 'cloth', 'click': 'metalClick', 'helmet': 'hitHelmet',
}
files = sorted(os.listdir(KEN))
for key, stem in KEN_MAP.items():
    for f in [f for f in files if f.startswith(stem)][:5]:
        x = load(os.path.join(KEN, f))
        db = env_db(x); pk = db.max(); i0 = int(np.argmax(db > pk - 30))
        nm = key.replace('.', '_') + '_' + os.path.splitext(f)[0][-1]
        write(nm, fade(x[max(0, i0 - 40):].copy(), 0.15), -2); add(key, nm)
    print(key, len(manifest.get(key, [])))

# one bundle the game fetches: {keys: {key: [names]}, data: {name: base64 mp3}}
import base64
data = {}
for names in manifest.values():
    for nm in names:
        p = os.path.join(OUT, nm + '.mp3')
        data[nm] = base64.b64encode(open(p, 'rb').read()).decode()
        os.remove(p)
json.dump({'keys': manifest, 'data': data}, open(os.path.join(OUT, 'bank.json'), 'w'), separators=(',', ':'))
print('files', sum(len(v) for v in manifest.values()))
