"""Breachpoint's own first-person tactical gloves and sleeves, modelled in code (no third-party asset).

The glove is a signed distance field built round the soldier rig's own right-hand bones, so it fits
that skeleton exactly. The field gives three things: a light mesh (marching cubes, simplified,
unwrapped), its skin weights, and full-detail textures baked by projecting every texel back onto the
detailed field (grain, seams, stitches, folds). The left hand is mirrored in the game.

  pip install numpy scipy scikit-image fast-simplification xatlas pillow
  python tools/gloves-asset.py rig.json out_dir          (rig.json: world position of every bone at rest)

Writes glove.npz + gloves_{n,m,o}.png; tools/gloves-pack.mjs turns them into public/models/gloves.glb.
Texture channels: m = colour masks (R hard rubber, G stretch fabric, B trim; none = leather),
o = R occlusion, G roughness, B detail shade.
"""
import json, sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
import fast_simplification, xatlas

rig, out = sys.argv[1], sys.argv[2]
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
B = {k: np.array(v, float) for k, v in json.load(open(rig))['bones'].items()}
R = lambda n: B['Right' + n]
F = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']
# gloved radius at each joint (m)
RAD = {'Index': [.0119, .0112, .0102, .0088], 'Middle': [.0121, .0114, .0104, .0090], 'Ring': [.0112, .0106, .0097, .0085],
       'Pinky': [.0102, .0094, .0087, .0076], 'Thumb': [.0165, .0148, .0132, .0108]}
CH = {f: np.array([R(f'Hand{f}{i}') for i in (1, 2, 3, 4)]) for f in F}
for f in F:  # fingertips reach a little past the last bone, and curve down with the finger
    c = CH[f]
    d = c[2] - c[1]; d /= np.linalg.norm(d)
    L = np.linalg.norm(c[3] - c[2])
    c[3] = c[2] + (d * .75 + (c[3] - c[2]) / L * .25) * L * (0.92 if f != 'Middle' else 1.0)
HAND, FORE = R('Hand'), R('ForeArm')
AX = (HAND - FORE) / np.linalg.norm(HAND - FORE)  # along the forearm, toward the hand
UP = np.array([0, 1., 0]) - AX * AX[1]; UP /= np.linalg.norm(UP)  # back of the hand
SIDE = np.cross(AX, UP)  # across the hand
if SIDE[2] < 0: SIDE = -SIDE  # thumb side positive

smin = lambda a, b, k: np.minimum(a, b) - np.maximum(k - np.abs(a - b), 0) ** 2 / (4 * k)
smax = lambda a, b, k: -smin(-a, -b, k)
step = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

def seg(p, a, b):
    d = b - a; t = np.clip((p - a) @ d / (d @ d), 0, 1)
    return t, np.linalg.norm(p - a - t[:, None] * d, axis=1)

def cone(p, a, b, ra, rb):
    t, d = seg(p, a, b)
    return d - (ra + (rb - ra) * t)

def noise(p, f, seed=0):
    """Smooth value noise, -1..1."""
    q = p * f + seed * 17.13; i = np.floor(q).astype(np.int64); u = q - i; u = u * u * (3 - 2 * u)
    def h(x, y, z):
        n = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 1274126177) & 0xffffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffff) / 32767.5 - 1
    x, y, z = i.T; a, b, c = u.T
    L = lambda m, n, t: m + (n - m) * t
    return L(L(L(h(x, y, z), h(x+1, y, z), a), L(h(x, y+1, z), h(x+1, y+1, z), a), b),
             L(L(h(x, y, z+1), h(x+1, y, z+1), a), L(h(x, y+1, z+1), h(x+1, y+1, z+1), a), b), c)

FD = {}  # per finger: dorsal direction and side direction per phalanx
for f in F:
    c = CH[f]; rows = []
    for i in range(3):
        d = c[i + 1] - c[i]; d /= np.linalg.norm(d)
        up = UP if f != 'Thumb' else (UP * .55 + SIDE * .75 - AX * .1)
        u = up - d * (up @ d); u /= np.linalg.norm(u)
        rows.append((d, u, np.cross(d, u)))
    FD[f] = rows

def finger_coord(p, f):
    """Nearest phalanx, distance along the finger (m from the first joint), angle round it (0 = back)."""
    c = CH[f]; best = np.full(len(p), 1e9); s = np.zeros(len(p)); ang = np.zeros(len(p)); d0 = np.zeros(len(p)); acc = 0
    for i in range(3):
        d, u, w = FD[f][i]; L = np.linalg.norm(c[i + 1] - c[i])
        t = (p - c[i]) @ d
        tc = np.clip(t, -1 if i == 0 else 0, 9 if i == 2 else L)
        q = p - c[i] - tc[:, None] * d; r = np.linalg.norm(q, axis=1)
        m = r < best
        best = np.where(m, r, best); s = np.where(m, acc + tc, s); ang = np.where(m, np.arctan2(q @ w, q @ u), ang)
        acc += L
    return s, ang, best

KN = {f: CH[f][0] + UP * .0085 + AX * -.001 for f in F[:4]}
WR = [HAND - AX * .052, HAND - AX * .004]  # cuff axis

def body(p):
    """Smooth glove body without plates; returns distance per part."""
    d = np.full(len(p), 1e9)
    fd = {}
    for f in F:
        c, r = CH[f], RAD[f]; e = np.full(len(p), 1e9)
        for i in range(3): e = smin(e, cone(p, c[i], c[i + 1], r[i], r[i + 1]), .003)
        fd[f] = e
    # palm: metacarpals fanning out from the wrist
    palm = np.full(len(p), 1e9)
    for f, z, r0, r1 in [('Index', .016, .0165, .0135), ('Middle', .006, .017, .0140), ('Ring', -.006, .0165, .0130), ('Pinky', -.015, .016, .0118)]:
        a = HAND + SIDE * z + AX * .006 - UP * .001
        palm = smin(palm, cone(p, a, CH[f][0] - UP * .0012, r0, r1), .013)
    # ball of the thumb, heel of the hand
    palm = smin(palm, cone(p, HAND + SIDE * .014 + AX * .012 - UP * .006, CH['Thumb'][0] + AX * .012 - UP * .002, .0165, .0180), .012)
    palm = smin(palm, cone(p, HAND - SIDE * .014 + AX * .016 - UP * .008, CH['Pinky'][0] - AX * .022 - UP * .007, .0140, .0125), .012)
    # web between thumb and index
    palm = smin(palm, cone(p, CH['Thumb'][0] + AX * .014, CH['Index'][0] - AX * .026 - UP * .004, .0120, .0110), .014)
    thumb = fd['Thumb']
    d = smin(palm, thumb, .010)
    four = np.minimum(np.minimum(fd['Index'], fd['Middle']), np.minimum(fd['Ring'], fd['Pinky']))
    d = smin(d, four, .0055)
    # cuff: an oval tube round the wrist
    q = p - WR[0]; t = np.clip(q @ AX / np.linalg.norm(WR[1] - WR[0]), 0, 1)
    q = q - np.outer(t * np.linalg.norm(WR[1] - WR[0]), AX)
    y, z, x = q @ UP, q @ SIDE, q @ AX
    ry, rz = .0265 - .003 * t, .0335 - .003 * t
    k = np.sqrt((y / ry) ** 2 + (z / rz) ** 2 + (x / .012) ** 2)
    cuff = (k - 1) * np.minimum(ry, rz)
    d = smin(d, cuff, .012)
    return d, fd, palm, cuff

# the knuckle line across the back of the hand, as a smooth arc: distance from the wrist by side position
_kz = np.array([(KN[f] - HAND) @ SIDE for f in F[:4]]); _kx = np.array([(KN[f] - HAND) @ AX for f in F[:4]])
ARC = np.polyfit(_kz, _kx, 2) * [.72, 1, 1] + [0, 0, .001]
def box2(x, z, hx, hz, r):
    qx, qz = np.abs(x) - hx + r, np.abs(z) - hz + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qz, 0)) + np.minimum(np.maximum(qx, qz), 0) - r

def plates(p, d):
    """Hard rubber: one moulded guard over the four knuckles, and two pads on the back of each finger."""
    q = p - HAND; hx, hy, hz = q @ AX, q @ UP, q @ SIDE
    x = (hx - np.polyval(ARC, hz) + .004) / np.sqrt(1 + np.polyval(np.polyder(ARC), hz) ** 2); mid = (_kz[0] + _kz[3]) / 2; half = (_kz[0] - _kz[3]) / 2 + .0085
    # scalloped edges: wider at each knuckle, narrower between them
    bump = np.max([np.exp(-((hz - z) / .0062) ** 2) for z in _kz], 0)
    out = box2(x, hz - mid, .0072 + .0036 * bump, half, .0055)
    lift = .0016 + .0030 * bump * np.exp(-((x) / .0075) ** 2)
    # two slots between every pair of knuckles
    for i in range(3):
        m = (_kz[i] + _kz[i + 1]) / 2
        slot = box2(x, hz - m, .0048, .00075, .0007); lift = lift - .0016 * step(.0004, -.0004, slot)
    edge = np.clip(-out / .0016, 0, 1); lift = lift * np.sqrt(np.clip(1 - (1 - edge) ** 2, 0, 1))
    g = np.where(hy > -.004, np.maximum(d - lift, out * .8), 1e9)
    pad = np.full(len(p), 1e9)
    for f in F:
        c, r = CH[f], RAD[f]
        for i in ([0, 1] if f != 'Thumb' else [1]):
            d, u, w = FD[f][i]; L = np.linalg.norm(c[i + 1] - c[i]); rr = (r[i] + r[i + 1]) / 2
            a, b = (.42, .86) if i == 0 and f != 'Thumb' else (.26, .80)
            q = p - c[i]; x = q @ d; y = q @ u; z = q @ w
            hx, hz = (b - a) * L / 2, rr * .60
            # rounded box, bent over the finger
            yy = np.sqrt(y * y + z * z) - rr
            ex = np.maximum(np.abs(x - (a + b) / 2 * L) - hx + .003, 0); ez = np.maximum(np.abs(np.arctan2(z, y)) * rr - hz + .003, 0)
            pad = np.minimum(pad, np.where(y > 0, np.sqrt(ex * ex + ez * ez + np.maximum(np.abs(yy) - .0004, 0) ** 2) - .0024, 1e9))
    return g, pad

SA = HAND - AX * .026  # strap centre
def strap(p, cuff):
    x = (p - SA) @ AX
    lift = .0021
    tab = step(-.2, .2, np.zeros(len(p)))
    q = p - SA; ang = np.arctan2(q @ SIDE, q @ UP)
    # the loose end of the strap lies on top across the back of the wrist
    over = np.where((ang > -.55) & (ang < .95), .0017, 0)
    band = np.maximum(np.abs(x) - .0125, cuff - lift - over)
    return band + tab * 0, ang, x

def field(p, detail):
    """Distance to the glove. With detail: seams, stitches, folds, grain, and the material of each point."""
    d, fd, palm, cuff = body(p)
    n = len(p)
    rubber = np.zeros(n); fabric = np.zeros(n); trim = np.zeros(n); shade = np.ones(n); rough = np.full(n, .62)
    four = np.stack([fd[f] for f in F], 1); fi = np.argmin(four, 1); fmin = four[np.arange(n), fi]
    # palm-side frame
    q = p - HAND; hx, hy, hz = q @ AX, q @ UP, q @ SIDE
    disp = np.zeros(n)
    onfinger = np.zeros(n)
    if detail:
        for i, f in enumerate(F):
            m = (fi == i) & (fmin < .006)
            if not m.any(): continue
            s, ang, _ = finger_coord(p[m], f); r = RAD[f]; c = CH[f]
            L = np.cumsum([0] + [np.linalg.norm(c[j + 1] - c[j]) for j in range(3)])
            on = step(.006, .013, s) if f != 'Thumb' else step(.010, .020, s)
            a = np.abs(ang); rr = np.interp(s, L, r)
            dsp = np.zeros(m.sum()); sh = np.ones(m.sum()); fab = np.zeros(m.sum())
            # side panels in stretch fabric, joined to the leather by a sunken seam and a row of stitches
            for edge in (1.02, 2.05):
                x = (a - edge) * rr
                dsp -= .00055 * np.exp(-(x / .0006) ** 2)
                sh -= .38 * np.exp(-(x / .0005) ** 2)
                xs = x + (.0017 if edge < 1.5 else -.0017)
                dash = step(.18, .32, np.abs(((s / .0030) % 1) - .5) * -1 + .5)
                st = np.exp(-(xs / .00042) ** 2) * dash
                dsp += .00034 * st; sh += .30 * st
            end = step(L[3] - .004, L[3] + .001, s)
            fab += step(1.00, 1.06, a) * (1 - step(2.01, 2.07, a)) * (1 - end)
            # the seam over the fingertip
            x = s - (L[3] - .0035)
            tip = np.exp(-(x / .0006) ** 2) * (1 - step(1.02, 1.08, a))
            dsp -= .0005 * tip; sh -= .32 * tip
            # creases where the finger bends: soft on the back, deep inside
            for j in (1, 2):
                for o, w in ((-.0034, .8), (0, 1.), (.0034, .8)):
                    x = s - L[j] - o + .0006 * np.sin(ang * 3 + j + o * 900)
                    dsp -= (.00030 + .00045 * step(1.9, 2.6, a)) * w * np.exp(-(x / .0009) ** 2)
                    sh -= .13 * w * np.exp(-(x / .0008) ** 2)
            # printed grip on the inside of the fingers
            grip = step(2.35, 2.5, a) * step(.010, .014, s)
            hexa = np.cos(s * 2 * np.pi / .0032) * np.cos((ang * rr) * 2 * np.pi / .0032)
            dsp += grip * .00016 * step(.1, .5, hexa); sh -= grip * .10 * step(.1, .5, hexa)
            disp[m] += on * dsp; shade[m] *= 1 + on * (sh - 1); fabric[m] += on * fab; onfinger[m] = on
        back = step(.000, .006, hy + .002) * (1 - onfinger)
        front = (1 - step(-.012, -.004, hy)) * (1 - onfinger)
        # back of the hand: a stretch panel with ribs between wrist and knuckle guard
        kx = np.max([(KN[f] - HAND) @ AX for f in F[:4]])
        cx, cz = .046, -.004
        zz = hz - cz + (hx - cx) * .22
        e = box2(hx - cx, zz, .027, .0215 + (hx - cx) * .22, .009)
        panel = back * (1 - step(-.0004, .0004, e))
        rib = np.cos(hx * 2 * np.pi / .0056)
        disp += panel * (.00055 * rib - .0002); shade *= 1 - panel * .20 * step(.2, 1, -rib)
        fabric += panel
        sm = back * np.exp(-(e / .0007) ** 2); disp -= .0006 * sm; shade -= .36 * sm
        ang2 = np.arctan2(hz - cz, hx - cx) * .029
        for off in (.0019, .0037):
            st = back * np.exp(-((e - off) / .00042) ** 2) * step(.18, .32, .5 - np.abs(((ang2 / .0030) % 1) - .5))
            disp += .00034 * st; shade += .28 * st
        # palm: a stitched reinforcement patch, and the lines the leather folds along
        pc = np.sqrt(((hx - .058) / .036) ** 2 + ((hz + .012 - (hx - .058) * .12) / .031) ** 2 + 1e-9); e2 = (pc - 1) * .031
        patch = front * (1 - step(-.0005, .0003, e2)); disp += patch * .0007
        rough += patch * .10; shade *= 1 - patch * .12
        st = front * np.exp(-((e2 + .0020) / .00042) ** 2) * step(.18, .32, .5 - np.abs(((np.arctan2(hz + .012, hx - .058) * .033 / .0030) % 1) - .5))
        disp += .00034 * st; shade += .28 * st
        for (x0, z0, x1, z1) in ((.088, -.050, .080, .010), (.070, -.052, .058, .012), (.030, .014, .060, .020)):
            a_, b_ = np.array([x0, z0]), np.array([x1, z1]); w = b_ - a_
            pq = np.stack([hx, hz], 1) - a_; t = np.clip(pq @ w / (w @ w), 0, 1)
            r_ = np.linalg.norm(pq - t[:, None] * w + np.stack([np.sin(t * 3.1) * .004, 0 * t], 1), axis=1)
            c_ = front * np.exp(-(r_ / .0013) ** 2); disp -= .0007 * c_; shade -= .16 * c_
        # broad soft folds, then leather grain
        w1 = noise(p * [1, 1, 1], 95, 1) * .6 + noise(p, 210, 2) * .3
        disp += (1 - fabric.clip(0, 1)) * .00055 * w1
        g1 = np.abs(noise(p, 900, 3)); g2 = np.abs(noise(p, 1700, 4))
        disp -= (1 - fabric.clip(0, 1)) * (.00010 * (1 - g1) ** 3 + .00006 * (1 - g2) ** 3)
        shade *= 1 + .10 * w1 + .10 * noise(p, 420, 5) - .10 * (1 - g1) ** 4
        # fabric weave
        wv = np.sin(hx * 2 * np.pi / .00125 + hz * 900) * np.sin(hz * 2 * np.pi / .00125 + hy * 5000)
        disp += fabric.clip(0, 1) * .00008 * wv; shade *= 1 + fabric.clip(0, 1) * .12 * wv
        rough += fabric.clip(0, 1) * .26
    d = d - disp
    g, pad = plates(p, d)
    hard = np.minimum(g, pad)
    if detail:
        # a thin groove round every pad, then the pad itself with a satin, faintly pebbled top
        gr = np.exp(-((hard - .0006) / .0007) ** 2); d = d + .0004 * gr; shade -= .30 * gr
        hard = hard - .00005 * noise(p, 1500, 7)
        r2 = step(.0003, -.0003, hard - d); rubber = r2
        ridge = np.cos(hx * 2 * np.pi / .0042) * (pad < g)
        hard = hard - .00022 * step(.3, .8, ridge)
        fabric *= 1 - r2; shade = shade * (1 - r2) + r2 * (1 + .10 * noise(p, 260, 8) + .10 * step(.3, .8, ridge))
        rough = rough * (1 - r2) + r2 * (.40 + .08 * noise(p, 500, 9))
        d = np.minimum(d, hard)
    else: d = smin(d, hard, .0012)
    b, ang, sx = strap(p, cuff)
    if detail:
        b = b - .00006 * np.sin(sx * 2 * np.pi / .0011) * np.sin(ang * .030 * 2 * np.pi / .0011)
        e = np.abs(np.abs(sx) - .0103)
        st = np.exp(-(e / .00045) ** 2) * step(.18, .32, .5 - np.abs(((ang * .030 / .0030) % 1) - .5))
        b = b - .0003 * st
        lab = (np.abs(ang - .15) < .34) & (np.abs(sx) < .0072)  # moulded tab on the strap
        r3 = step(.0002, -.0002, b - d); t2 = r3 * lab
        b = b - .0010 * step(0, .0010, np.minimum(.34 * .03 - np.abs(ang - .15) * .03, .0072 - np.abs(sx)))
        r3 = step(.0002, -.0002, b - d); t2 = r3 * lab
        rubber = rubber * (1 - r3) + t2; fabric *= 1 - r3; trim = r3 * (1 - t2)
        shade = shade * (1 - r3) + r3 * (1 + .25 * st + .08 * noise(p, 700, 11) - .2 * (np.abs(sx) > .0118))
        rough = rough * (1 - r3) + r3 * np.where(lab, .42, .85)
        d = np.minimum(d, b)
        # binding at the cuff's edge
        ex = (p - WR[0]) @ AX; edge = np.exp(-((ex + .008) / .003) ** 2); trim = np.maximum(trim, step(.3, .6, edge)); shade -= .1 * edge
        return d, rubber.clip(0, 1), fabric.clip(0, 1), trim.clip(0, 1), shade.clip(.2, 1.6), rough.clip(.2, 1)
    return smin(d, b, .0010)

def chunked(fn, p, n=250000):
    r = [fn(p[i:i + n]) for i in range(0, len(p), n)]
    return np.concatenate(r) if not isinstance(r[0], tuple) else tuple(np.concatenate(x) for x in zip(*r))

def grad(fn, p, h):
    g = np.zeros_like(p)
    for k in range(3):
        e = np.zeros(3); e[k] = h
        g[:, k] = fn(p + e) - fn(p - e)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-12)

# ---------------------------------------------------------------- mesh
pts = np.concatenate([CH[f] for f in F] + [np.array(WR)])
lo, hi = pts.min(0) - .024, pts.max(0) + .024
lo = np.minimum(lo, WR[0] - .045); hi = np.maximum(hi, WR[0] + .045)
hi[0] = min(hi[0], WR[0][0] + .012)
V = .0011
ax = [np.arange(lo[k], hi[k], V) for k in range(3)]
G = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
base = lambda p: field(p, False)
vol = chunked(base, G).reshape([len(a) for a in ax])
v, f, _, _ = marching_cubes(vol, 0, spacing=(V, V, V)); v += lo
# leave the cuff open under the sleeve
f = f[(v[f].mean(1) - (WR[0] - AX * .010)) @ AX > 0]
TARGET = 9000
v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=TARGET)
v = v.astype(float); used = np.unique(f); remap = -np.ones(len(v), int); remap[used] = np.arange(len(used)); v = v[used]; f = remap[f]
for _ in range(3): v -= base(v)[:, None] * grad(base, v, .0005)  # back onto the surface
nrm = grad(base, v, .0012)
fn_ = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
if (fn_ * nrm[f].mean(1)).sum(1).mean() < 0: f = f[:, ::-1]
print('glove', len(v), 'verts', len(f), 'tris')

# ---------------------------------------------------------------- skin weights
JOINTS = ['ForeArm', 'Hand'] + [f'Hand{n}{i}' for n in F for i in (1, 2, 3)]
def weights(p):
    W = np.zeros((len(p), len(JOINTS)))
    fdist = np.stack([np.min([cone(p, CH[n][i], CH[n][i + 1], RAD[n][i], RAD[n][i + 1]) for i in range(3)], 0) for n in F], 1)
    fi = np.argmin(fdist, 1)
    for k, n in enumerate(F):
        m = fi == k
        if not m.any(): continue
        s, _, _ = finger_coord(p[m], n); c = CH[n]
        L = np.cumsum([0] + [np.linalg.norm(c[j + 1] - c[j]) for j in range(3)])
        w0 = step(-.009, .007, s) if n != 'Thumb' else step(-.018, .012, s)
        w0 *= 1 - step(.006, .016, fdist[m, k])
        a = step(L[1] - .006, L[1] + .006, s); b = step(L[2] - .005, L[2] + .005, s)
        j = 2 + k * 3
        w = np.zeros((m.sum(), len(JOINTS)))
        w[:, j] = w0 * (1 - a); w[:, j + 1] = w0 * a * (1 - b); w[:, j + 2] = w0 * a * b; w[:, 1] = 1 - w0
        W[m] = w
    x = (p - HAND) @ AX; h = step(-.020, .012, x)
    W[:, 0] = W[:, 1] * (1 - h); W[:, 1] *= h
    return W
def top4(W):
    idx = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, idx, 1); w /= w.sum(1, keepdims=True)
    return idx.astype(np.uint8), w.astype(np.float32)

# ---------------------------------------------------------------- unwrap + bake
def tangent_bake(v, nrm, f, uv, size, sample, spread):
    """For each texel: point on the light mesh -> detailed surface -> its normal in the renderer's own tangent frame."""
    H = size
    P = np.zeros((H * H, 3)); N = np.zeros((H * H, 3)); T = np.zeros((H * H, 3)); Bt = np.zeros((H * H, 3)); on = np.zeros(H * H, bool)
    for t in f:
        a, b, c = uv[t] * H
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c) - 1.5).astype(int).clip(0, H - 1); x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c) + 1.5).astype(int).clip(0, H - 1)
        den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(den) < 1e-9: continue
        X, Y = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1)); x, y = X.ravel() + .5, Y.ravel() + .5
        l0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / den; l1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / den; l2 = 1 - l0 - l1
        ins = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6); k = Y.ravel() * H + X.ravel()
        near = (np.minimum(np.minimum(l0, l1), l2) > -.35) & ~on[k]
        m = ins | near
        if not m.any(): continue
        k = k[m]; l = np.stack([l0, l1, l2], 1)[m]
        P[k] = l @ v[t]; nn = l @ nrm[t]; nn /= np.linalg.norm(nn, axis=1, keepdims=True); N[k] = nn
        q0, q1 = v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]; s0, s1 = uv[t[1]] - uv[t[0]], uv[t[2]] - uv[t[0]]
        q1p, q0p = np.cross(q1, nn), np.cross(nn, q0)
        T[k] = q1p * s0[0] + q0p * s1[0]; Bt[k] = q1p * s0[1] + q0p * s1[1]
        on[k[ins[m]]] = True
        P[k[~ins[m]]] = P[k[~ins[m]]]
    fill = np.linalg.norm(N, axis=1) > 0
    i = np.where(fill)[0]
    nd, extra = sample(P[i], N[i])
    det = np.maximum((T[i] ** 2).sum(1), (Bt[i] ** 2).sum(1)); sc = 1 / np.sqrt(np.maximum(det, 1e-30))
    M = np.stack([T[i] * sc[:, None], Bt[i] * sc[:, None], N[i]], 2)
    M[np.abs(np.linalg.det(M)) < 1e-4] = np.eye(3)
    nt = np.linalg.solve(M, nd[:, :, None])[:, :, 0]
    nt[:, 2] = np.maximum(nt[:, 2], .15); nt /= np.linalg.norm(nt, axis=1, keepdims=True)
    img = lambda c, bg: (lambda a: (a.__setitem__(i, c), a.reshape(H, H, -1))[1])(np.tile(np.array(bg, float), (H * H, 1)))
    # the glTF loader flips Y for meshes without tangents, so store it flipped
    nimg = img(nt * [1, -1, 1] * .5 + .5, [.5, .5, 1])
    imgs = [nimg] + [img(e, bg) for e, bg in extra]
    # bleed colours past the islands so mipmaps don't pull in the background
    mask = np.zeros(H * H, bool); mask[i] = True; mask = mask.reshape(H, H)
    from scipy.ndimage import distance_transform_edt
    _, (iy, ix) = distance_transform_edt(~mask, return_indices=True)
    return [im[iy, ix] for im in imgs]

vm, idx, uvs = xatlas.parametrize(v.astype(np.float32), f.astype(np.uint32), nrm.astype(np.float32))
v, nrm, f = v[vm], nrm[vm], idx.astype(int); uv = uvs.astype(float)
print('unwrapped', len(v))
def occl(fn, p, n):
    a = np.zeros(len(p))
    for h, w in ((.0015, .30), (.004, .30), (.009, .25), (.018, .15)): a += w * np.clip((h - fn(p + n * h)) / h, 0, 1)
    return np.clip(1 - 1.15 * a, .12, 1)
def glove_sample(P, N):
    det = lambda q: field(q, True)[0]
    p = P.copy()
    for _ in range(3): p -= np.clip(chunked(det, p), -.002, .002)[:, None] * N
    nd = np.concatenate([grad(det, c, .00012) for c in np.array_split(p, max(1, len(p) // 200000))])
    _, ru, fa, tr, sh, ro = chunked(lambda q: field(q, True), p)
    ao = np.concatenate([occl(base, c, n) for c, n in zip(np.array_split(p, 12), np.array_split(N, 12))])
    return nd, [(np.stack([ru, fa, tr], 1), [0, 0, 0]), (np.stack([ao, ro, sh * .6], 1), [1, .6, .6])]
n_, m_, o_ = tangent_bake(v, nrm, f, uv, SIZE, glove_sample, 0)
save = lambda a, n: Image.fromarray((a.clip(0, 1) * 255 + .5).astype(np.uint8)).save(f'{out}/{n}.png')
save(n_, 'glove_n'); save(m_, 'glove_m'); save(o_, 'glove_o')
j, w = top4(weights(v))

# ---------------------------------------------------------------- sleeve: a cloth tube from the cuff past the elbow
ARM = R('Arm')
A0 = HAND - AX * .034; Lf = np.linalg.norm(A0 - FORE); UA = (ARM - FORE) / np.linalg.norm(ARM - FORE)
NU, NV = 48, 72; LEN = Lf + .13
def axis(s):  # s: metres back from the wrist opening
    fore = A0 - AX * s[:, None]; up = FORE + UA * (s - Lf)[:, None]; k = step(Lf - .035, Lf + .035, s)[:, None]
    return fore * (1 - k) + up * k
def fold(u, s):
    """Cloth displacement in metres: soft bunching at the cuff and inside the elbow, long drag lines between."""
    q = np.stack([np.cos(u) * 1.0, np.sin(u) * 1.0, s * 14], 1)
    a = noise(q, 1.3, 21); b = noise(q + a[:, None] * .5, 2.1, 22)
    ring = np.sin(s * 2 * np.pi / .021 + 2.2 * np.sin(u + 1) + 2.6 * a) ; ring = np.sign(ring) * np.abs(ring) ** .8
    drag = np.sin(u * 5 + s * 34 + 3 * b)
    cuffz = np.exp(-(((s - .045) / .030) ** 2)); elb = np.exp(-(((s - Lf) / .055) ** 2))
    return .0026 * ring * (cuffz + elb * 1.2 + .22) + .0014 * drag * (1 - cuffz * .6) + .0020 * b
def sleeve(u, s, fine):
    c = axis(s); r = np.interp(s, [0, .02, .09, .17, Lf, Lf + .13], [.0375, .0400, .0455, .0510, .0560, .0640])
    r = r + fold(u, s) * step(.012, .030, s)
    hem = 1 - step(.0195, .0215, s); r = r + .0013 * hem  # doubled hem at the opening
    r = np.where(s < .002, r - .004 * (1 - s / .002), r)
    if fine:
        r = r - .0006 * np.exp(-(((s - .0205) / .0007) ** 2))
        for o in (.0050, .0165): r = r + .00035 * np.exp(-(((s - o) / .00045) ** 2)) * step(.18, .32, .5 - np.abs(((u * .040 / .0032) % 1) - .5))
        sm = u - 2.6; r = r - .0008 * np.exp(-((sm * .045 / .0008) ** 2))
        for o in (.0026, .0052): r = r + .00035 * np.exp(-(((sm * .045 - o) / .00045) ** 2)) * step(.18, .32, .5 - np.abs(((s / .0032) % 1) - .5))
        # ripstop: a fine weave with a raised grid thread every 5 mm
        r = r + .00006 * np.sin(u * 40 / .0016 * .00016 * 100 * .4) * np.sin(s * 2 * np.pi / .0011)
        gx = np.abs(((u * 8) / (2 * np.pi) * 6 % 1) - .5); gs = np.abs(((s / .0052) % 1) - .5)
        r = r + .00016 * (np.exp(-((gx - .5) / .05) ** 2) + np.exp(-((gs - .5) / .05) ** 2))
    y, z = np.cos(u), np.sin(u)
    return c + (r * .94 * y)[:, None] * UP + (r * 1.04 * z)[:, None] * SIDE
su, sv = np.meshgrid(np.linspace(0, 2 * np.pi, NU + 1), np.linspace(0, 1, NV + 1) ** 1.0 * LEN); u, s = su.ravel(), sv.ravel()
def snorm(u, s, fine, h):
    a = sleeve(u + h / .045, s, fine) - sleeve(u - h / .045, s, fine); b = sleeve(u, s + h, fine) - sleeve(u, np.maximum(s - h, 0), fine)
    n = np.cross(a, b); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    o = sleeve(u, s, fine) - axis(s); return n * np.where((n * o).sum(1) < 0, -1, 1)[:, None]
V2 = sleeve(u, s, False); N2 = snorm(u, s, False, .002)
UV2 = np.stack([u / (2 * np.pi), s / LEN], 1)
q = (np.arange(NV)[:, None] * (NU + 1) + np.arange(NU)).ravel(); F2 = np.concatenate([np.stack([q, q + 1, q + NU + 1], 1), np.stack([q + 1, q + NU + 2, q + NU + 1], 1)])
if (np.cross(V2[F2[:, 1]] - V2[F2[:, 0]], V2[F2[:, 2]] - V2[F2[:, 0]]) * N2[F2].mean(1)).sum(1).mean() < 0: F2 = F2[:, ::-1]
SS = SIZE // 2
def sleeve_bake():
    X, Y = np.meshgrid((np.arange(SS) + .5) / SS, (np.arange(SS) + .5) / SS); uu, ss = X.ravel() * 2 * np.pi, Y.ravel() * LEN
    nd = snorm(uu, ss, True, .00022); nn = snorm(uu, ss, False, .002)
    a = sleeve(uu + .01, ss, False) - sleeve(uu - .01, ss, False); b = sleeve(uu, ss + .001, False) - sleeve(uu, np.maximum(ss - .001, 0), False)
    if ((np.cross(a, b) * nn).sum(1)).mean() < 0: q0, q1, s0, s1 = b, a, [0, 1], [1, 0]
    else: q0, q1, s0, s1 = a, b, [1, 0], [0, 1]
    q1p, q0p = np.cross(q1, nn), np.cross(nn, q0)
    # per-texel derivatives: scale uv steps by how far each finite difference moved
    du, dv = .02 / (2 * np.pi), .002 / LEN
    S0 = np.array(s0) * [du, dv]; S1 = np.array(s1) * [du, dv]
    T = q1p * S0[0] + q0p * S1[0]; Bt = q1p * S0[1] + q0p * S1[1]
    sc = 1 / np.sqrt(np.maximum((T ** 2).sum(1), (Bt ** 2).sum(1)))[:, None]
    nt = np.linalg.solve(np.stack([T * sc, Bt * sc, nn], 2), nd[:, :, None])[:, :, 0]
    nt[:, 2] = np.maximum(nt[:, 2], .15); nt /= np.linalg.norm(nt, axis=1, keepdims=True)
    save((nt * [1, -1, 1] * .5 + .5).reshape(SS, SS, 3), 'sleeve_n')
    f0 = fold(uu, ss); cav = np.clip(f0 / .0035, -1, 1)
    p3 = np.stack([np.cos(uu) * .045, np.sin(uu) * .045, ss], 1)
    ao = np.clip(.86 + .30 * cav, .25, 1) * (.45 + .55 * step(0, .006, ss))
    sh = 1 + .10 * cav + .10 * noise(p3, 60, 31) + .07 * noise(p3, 900, 32) + .05 * noise(p3, 240, 33)
    hem = 1 - step(.0195, .0215, ss)
    sh -= .30 * np.exp(-(((ss - .0205) / .0007) ** 2)) + .25 * np.exp(-((((uu - 2.6) * .045) / .0008) ** 2))
    sh += .06 * hem
    save(np.stack([ao, np.full(len(uu), .90) + .06 * noise(p3, 300, 34), sh * .6], 1).reshape(SS, SS, 3), 'sleeve_o')
sleeve_bake()
x = (V2 - FORE) @ AX; k = step(-.05, .05, x)
np.savez(f'{out}/glove.npz', v=v.astype(np.float32), n=nrm.astype(np.float32), uv=uv.astype(np.float32), f=f.astype(np.uint16), j=j, w=w,
         v2=V2.astype(np.float32), n2=N2.astype(np.float32), uv2=UV2.astype(np.float32), f2=F2.astype(np.uint16), k2=k.astype(np.float32))
json.dump({'joints': ['Right' + n for n in JOINTS] + ['RightArm'],
  'glove': {k_: np.asarray(a).ravel().round(6).tolist() for k_, a in (('POSITION', v), ('NORMAL', nrm), ('TEXCOORD_0', uv), ('index', f), ('JOINTS_0', j), ('WEIGHTS_0', w))},
  'sleeve': {k_: np.asarray(a).ravel().round(6).tolist() for k_, a in (('POSITION', V2), ('NORMAL', N2), ('TEXCOORD_0', UV2), ('index', F2),
     ('JOINTS_0', np.tile([0, len(JOINTS), 0, 0], (len(V2), 1))), ('WEIGHTS_0', np.stack([k, 1 - k, 0 * k, 0 * k], 1)))}}, open(f'{out}/gloves.json', 'w'))
print('sleeve', len(V2), 'verts', len(F2), 'tris')
