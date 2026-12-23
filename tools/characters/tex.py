# Texturas dos personagens: atlas 1024, inscrições apagadas, máscara de tecido no canal azul da normal.
# uso: python3 -I tex.py <pasta com as pastas do Rocketbox> <saída>
import sys
import numpy as np
from PIL import Image, ImageFilter
R, O = sys.argv[1] + '/', sys.argv[2] + '/'
C = { # id: pasta, prefixo, sufixo, espaços do kit, textos a apagar (cx,cy,l,a do corpo), regra da máscara
 'mf': ('Military_Female_01', 'sf003', '_acu', {'head': 'h', 'helmet': 't', 'equipment': 'q'}, [(.17,.555,.12,.17)], 'all'),
 'cf': ('Police_Female_01', 'm157', '', {'head': 'h', 'helmet': 't', 'equipment': 'q', 'pistol': 'p'}, [(.47,.44,.12,.06),(.147,.53,.09,.05),(.853,.53,.09,.05),(.54,.895,.1,.17)], 'all'),
 'sf': ('Security_Female_01', 'f170', '', {'head': 'h', 'hat': 't', 'pistol': 'p'}, [(.495,.25,.17,.05),(.404,.487,.09,.05)], 'dark'),
 'rf': ('Sports_Female_02', 'f013', '', {'head': 'h', 'opacity': 'q'}, [], 'skin'),
 'bf': ('Fire_Female_01', 'm131', '', {'head': 'h', 'helmet': 't', 'mask': 'q'}, [], 'fire'),
 'sm': ('Police_Male_02', 'm158', '', {'head': 'h', 'helmet': 't', 'equipment': 'q', 'pistol': 'p'}, [(.495,.283,.15,.07),(.434,.445,.1,.05)], 'dark'),
 'pm': ('Police_Male_04', 'm173', '', {'head': 'h', 'equipment': 'q', 'pistol': 'p'}, [(.415,.51,.12,-.06),(.59,.565,.1,-.08),(.145,.475,.07,-.05),(.855,.475,.07,-.05)], 'dark'),
 'nf': ('Military_Female_02', 'sf004', '_acu', {'head': 'h', 'equipment': 'q'}, [(.17,.555,.12,.17)], 'all'),
 'vm': ('Police_Male_06', 'm175', '', {'head': 'h'}, [(.495,.33,.14,.07),(.495,.6,.14,.07),(.17,.03,.07,.07)], 'vest'),
}
SLOT = {'h': (0, 0, 512), 't': (512, 0, 512), 'q': (0, 512, 512), 'p': (512, 512, 256)}
def lum(a): return a @ np.array([.3, .59, .11])
def fill(a, bad, it=60): # preenche pixels ruins com os vizinhos bons
    a = a.astype(float).copy(); g = (~bad).astype(float); a *= g[..., None]
    out, w = a.copy(), g.copy(); r = 2
    while (w <= 0).any() and r < 400:
        k = ImageFilter.BoxBlur(r); W = np.array(Image.fromarray((g * 255).astype('uint8')).filter(k)).astype(float) / 255
        B = np.stack([np.array(Image.fromarray(np.clip(a[..., i], 0, 255).astype('uint8')).filter(k)).astype(float) for i in range(3)], -1)
        m = (w <= 0) & (W > .04); out[m] = B[m] / W[m][:, None]; w[m] = 1; r *= 2
    return np.clip(out, 0, 255)
def load(d, n, s, mode='RGB'): return Image.open(R + d + '/' + n + '.tga').convert(mode).resize((s, s), Image.LANCZOS)
def erase(a, boxes, n):
    bad = np.zeros(a.shape[:2], bool); H, W = bad.shape
    for cx, cy, w, h in boxes:
        whole = h < 0; h = abs(h) # altura negativa: apaga a caixa inteira
        y0, y1, x0, x1 = [int(v) for v in ((cy - h / 2) * H, (cy + h / 2) * H, (cx - w / 2) * W, (cx + w / 2) * W)]; s = a[y0:y1, x0:x1]; L = lum(s.astype(float)); sat = s.max(2).astype(int) - s.min(2)
        t = (L > np.median(L) + 22) | (sat > 40) | whole; bad[y0:y1, x0:x1] = np.array(Image.fromarray(t.astype('uint8') * 255).filter(ImageFilter.MaxFilter(7))) > 0
    r = fill(a, bad); g = np.random.default_rng(3).normal(0, 3.5, bad.shape); r[bad] += g[bad][:, None]; n = n.copy(); n[bad] = (128, 128, 255); return np.clip(r, 0, 255), n
def blackbg(a): # fundo do atlas original: preto puro
    b = a.max(2) < 3; return np.array(Image.fromarray(b.astype('uint8') * 255).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))) > 0
def cloth(a, rule):
    a = a.astype(float); mx, mn = a.max(2), a.min(2); sat = (mx - mn) / np.maximum(mx, 8); warm = a[..., 0] - a[..., 2]; H, W = mx.shape; v = np.mgrid[:H, :W][0] / H
    if rule == 'all': m = np.ones_like(mx)
    elif rule == 'dark': m = 1 - ((warm > 26) & (mx > 85)); 
    elif rule == 'skin': m = 1 - ((warm > 24) & (mx > 95))
    elif rule == 'vest': m = (1 - ((warm > 20) & (mx > 80))) * (lum(a) < 135)
    elif rule == 'fire': m = (warm > 22) & (a[..., 1] / np.maximum(a[..., 0], 1) < .82) & (mx > 45)
    return np.array(Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.GaussianBlur(1)))
def save(k, c, n, m, alpha=None):
    n = n.copy(); n[..., 2] = m; im = Image.fromarray(c.astype('uint8'))
    if alpha is not None: im.putalpha(Image.fromarray(alpha))
    im.save(O + k + '_c.webp', quality=80, method=6); Image.fromarray(n.astype('uint8')).save(O + k + '_n.webp', quality=78, method=6)
for k, (d, p, suf, kit, txt, rule) in C.items():
    if len(sys.argv) > 3 and k not in sys.argv[3].split(','): continue
    c = np.array(load(d, f'{p}_body_color{suf}', 1024)); n = np.array(load(d, f'{p}_body_normal', 1024)); bg = blackbg(c); c, n = erase(c, txt, n); c = fill(c, bg)
    m = cloth(c, rule)
    if k in ('mf', 'nf'): # botas claras ficam escuras, como nos outros soldados
        w = c[..., 0] - c[..., 2]; yy = np.mgrid[:1024, :1024][0] / 1024; b = Image.fromarray(((w > 9) & (c.mean(2) > 75) & (yy > .74)).astype('uint8') * 255).filter(ImageFilter.MedianFilter(7)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(2)); b = np.array(b) / 255; c = c * (1 - b[..., None] * np.array([.5, .55, .6]))
    save('body_' + k, c, n, m)
    A = np.full((1024, 1024, 3), 60.); N = np.zeros((1024, 1024, 3)); N[:] = (128, 128, 255); M = np.zeros((1024, 1024), 'uint8'); al = np.full((1024, 1024), 255, 'uint8') if k == 'rf' else None
    for part, s in kit.items():
        x, y, z = SLOT[s]; cs = suf if part in ('helmet', 'equipment') else ''; a = np.array(load(d, f'{p}_{part}_color{cs}', z)); bg = blackbg(a)
        try: q = np.array(load(d, f'{p}_{part}_normal', z))
        except FileNotFoundError: q = np.full((z, z, 3), (128, 128, 255), 'uint8')
        if part == 'hat': a, q = erase(a, [(.62, .80, .18, .1)], q)
        if part == 'opacity': al[y:y+z, x:x+z] = np.array(load(d, f'{p}_{part}_color', z, 'RGBA'))[..., 3]
        A[y:y+z, x:x+z] = fill(a, bg); N[y:y+z, x:x+z] = q
        mm = np.zeros((z, z), 'uint8')
        if part in ('hat', 'equipment') or (part == 'helmet' and k != 'bf'): mm = cloth(a, 'all' if k in ('mf', 'nf') else 'dark')
        if part == 'equipment' and k == 'pm': mm[:] = 0
        M[y:y+z, x:x+z] = mm
    save('kit_' + k, A, N, M, al)
    print(k)
