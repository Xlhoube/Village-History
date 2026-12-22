#!/usr/bin/env python3
"""Arte pintada da Aldeia Viva (Godot): sprites ilustrados gerados a 4x e
reduzidos com Lanczos. Direção: aldeia costeira portuguesa, luz quente,
branco caiado + terracota, sombra suave. Sem formas planas infantis:
textura, gradientes, telhas, pedra, folhagem em camadas."""
import math, os, random
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

OUT = os.path.join(os.path.dirname(__file__), "..", "assets")
os.makedirs(OUT, exist_ok=True)
SS = 4  # supersampling
rng = random.Random(20261222)

def canvas(w, h):
    return Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))

def save(img, name, w, h):
    img = img.resize((w, h), Image.LANCZOS)
    img.save(os.path.join(OUT, name))
    print(name, img.size)

def S(v): return v * SS
def box(x0, y0, x1, y1): return [S(x0), S(y0), S(x1), S(y1)]
def pts(p): return [(S(x), S(y)) for x, y in p]

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
def shade(c, f): return tuple(max(0, min(255, int(v * f))) for v in c)

def vgrad(img, rect, top, bottom):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = rect
    for y in range(int(y0), int(y1)):
        t = (y - y0) / max(1, (y1 - y0))
        d.line([(x0, y), (x1, y)], fill=lerp(top, bottom, t) + (255,))

def soft_shadow(img, cx, cy, rx, ry, alpha=90):
    sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(sh)
    d.ellipse(box(cx - rx, cy - ry, cx + rx, cy + ry), fill=(30, 40, 25, alpha))
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(S(6))))

# ---------------------------------------------------------------- fundo
def make_background():
    W, H = 1152, 648
    img = canvas(W, H)
    vgrad(img, (0, 0, S(W), S(H)), (122, 168, 92), (88, 138, 74))
    d = ImageDraw.Draw(img, "RGBA")
    # manchas de prado suaves
    blotch = Image.new("RGBA", img.size, (0, 0, 0, 0))
    bd = ImageDraw.Draw(blotch)
    for _ in range(90):
        x, y = rng.uniform(180, W), rng.uniform(0, H)
        r = rng.uniform(40, 150)
        c = rng.choice([(140, 182, 98), (104, 152, 80), (156, 190, 104), (96, 142, 78)])
        bd.ellipse(box(x - r, y - r * .55, x + r, y + r * .55), fill=c + (46,))
    img.alpha_composite(blotch.filter(ImageFilter.GaussianBlur(S(18))))
    d = ImageDraw.Draw(img, "RGBA")
    # textura do prado: traços curtos discretos
    for _ in range(420):
        x, y = rng.uniform(215, W-6), rng.uniform(6, H-6)
        d.line(pts([(x, y), (x + rng.uniform(-2, 2), y - rng.uniform(4, 8))]),
               fill=shade((104, 156, 82), rng.uniform(.9, 1.12)) + (38,), width=6)
    # mar (oeste) com gradiente e areia
    sea = Image.new("RGBA", img.size, (0, 0, 0, 0))
    vgrad(sea, (0, 0, S(190), S(H)), (64, 140, 168), (38, 104, 140))
    mask = Image.new("L", img.size, 0)
    md = ImageDraw.Draw(mask)
    shore = [(150 + 26 * math.sin(y / 90.0), y) for y in range(0, H + 40, 40)]
    md.polygon(pts([(0, 0)] + shore + [(0, H)]), fill=255)
    img.paste(sea, (0, 0), mask)
    d = ImageDraw.Draw(img, "RGBA")
    # areia
    sand = [(x + 44, y) for x, y in shore]
    d.polygon(pts(shore + sand[::-1]), fill=(232, 210, 164, 255))
    for _ in range(500):
        y = rng.uniform(0, H); x = 150 + 26 * math.sin(y / 90) + rng.uniform(2, 42)
        d.ellipse(box(x, y, x + 2.2, y + 1.4), fill=(214, 190, 140, 120))
    # espuma na linha de água (base; o Godot anima por cima)
    for off, a, wdt in [(0, 200, 5), (10, 110, 4), (22, 60, 3)]:
        line = [(x + off + 4 * math.sin(y / 47.0), y) for x, y in shore]
        d.line(pts(line), fill=(245, 250, 248, a), width=S(wdt))
    # caminhos de terra com bordos
    def path(p0, p1, bend=40, width=30):
        mid = ((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2 + bend)
        curve = []
        for i in range(41):
            t = i / 40
            x = (1-t)**2*p0[0] + 2*(1-t)*t*mid[0] + t*t*p1[0]
            y = (1-t)**2*p0[1] + 2*(1-t)*t*mid[1] + t*t*p1[1]
            curve.append((x, y))
        for wdt, c in [(width + 8, (168, 142, 104, 255)), (width, (196, 170, 128, 255)),
                       (width - 12, (208, 184, 142, 255))]:
            d.line(pts(curve), fill=c, width=S(wdt), joint="curve")
        for _ in range(160):
            t = rng.random(); i = int(t * 40)
            x, y = curve[i]
            x += rng.uniform(-width/2, width/2); y += rng.uniform(-5, 5)
            d.ellipse(box(x, y, x + rng.uniform(2, 5), y + 2), fill=(176, 150, 112, 130))
    path((430, 300), (640, 368), 26)
    path((830, 292), (652, 362), 30)
    path((505, 392), (215, 420), 46, 26)
    path((640, 440), (660, 640), -20, 28)
    # praça: calçada portuguesa (elipse, anéis e pedras)
    cx, cy, rx, ry = 640, 372, 168, 92
    soft_shadow(img, cx, cy + 8, rx, ry, 60)
    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse(box(cx-rx, cy-ry, cx+rx, cy+ry), fill=(206, 188, 158, 255))
    for k in range(9, 0, -1):
        f = k / 9
        c = (196, 176, 146) if k % 2 else (216, 198, 168)
        d.ellipse(box(cx-rx*f, cy-ry*f, cx+rx*f, cy+ry*f), fill=c + (255,))
    for ang in range(0, 360, 12):
        a = math.radians(ang)
        d.line(pts([(cx + 26*math.cos(a), cy + 15*math.sin(a)),
                    (cx + rx*math.cos(a), cy + ry*math.sin(a))]),
               fill=(172, 152, 124, 80), width=S(2))
    for _ in range(700):
        a, f = rng.uniform(0, TAU := math.tau), math.sqrt(rng.random())
        x, y = cx + rx*f*math.cos(a), cy + ry*f*math.sin(a)
        d.ellipse(box(x, y, x+3.4, y+2.2), fill=(186, 166, 136, 110))
    d.ellipse(box(cx-rx, cy-ry, cx+rx, cy+ry), outline=(150, 128, 100, 255), width=S(4))
    d.ellipse(box(cx-30, cy-17, cx+30, cy+17), fill=(188, 166, 134, 255),
              outline=(150, 128, 100, 255), width=S(3))
    # flores do prado (discretas)
    for _ in range(90):
        x, y = rng.uniform(230, W-10), rng.uniform(10, H-10)
        if ((x-cx)/rx)**2 + ((y-cy)/ry)**2 < 1.15: continue
        c = rng.choice([(250, 246, 220), (246, 214, 120), (238, 170, 180)])
        d.ellipse(box(x, y, x+3, y+3), fill=c + (120,))
    # luz quente diagonal + vinheta suave
    light = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(light)
    for i in range(60):
        a = int(46 * (1 - i / 60))
        ld.line([(S(W - i * 14), 0), (S(W), S(i * 10))], fill=(255, 214, 150, a), width=S(16))
    img.alpha_composite(light.filter(ImageFilter.GaussianBlur(S(30))))
    save(img, "fundo.png", W, H)

# ---------------------------------------------------------------- casas
def make_house(name, wall, roof_c, shutter, flip=False, w=240, h=210):
    img = canvas(w, h)
    d = ImageDraw.Draw(img, "RGBA")
    cx = w / 2
    soft_shadow(img, cx + 10, h - 14, 96, 15, 105)
    # parede lateral (profundidade) + frontal
    d.polygon(pts([(cx+62, 92), (cx+92, 74), (cx+92, 168), (cx+62, 184)]), fill=shade(wall, .80) + (255,))
    vgrad(img, (S(cx-78), S(88), S(cx+62), S(186)), shade(wall, 1.04), shade(wall, .88))
    d = ImageDraw.Draw(img, "RGBA")
    # textura caiada
    for _ in range(260):
        x, y = rng.uniform(cx-76, cx+60), rng.uniform(92, 182)
        d.ellipse(box(x, y, x+4, y+2.4), fill=shade(wall, rng.uniform(.9, 1.05)) + (70,))
    # fundação de pedra
    d.rectangle(box(cx-78, 168, cx+62, 186), fill=(150, 138, 124, 255))
    for _ in range(46):
        x, y = rng.uniform(cx-76, cx+56), rng.uniform(170, 182)
        d.rounded_rectangle(box(x, y, x+rng.uniform(8, 16), y+6), radius=S(3),
                            fill=shade((150, 138, 124), rng.uniform(.85, 1.12)) + (255,))
    # telhado com telhas (linhas + canais)
    roof = [(cx-94, 96), (cx-8, 30), (cx+78, 96)]
    d.polygon(pts(roof), fill=roof_c + (255,))
    for row in range(7):
        t = row / 7
        y = 96 - 62 * t
        xl = cx - 94 + 86 * t; xr = cx + 78 - 86 * t
        d.line(pts([(xl, y), (xr, y)]), fill=shade(roof_c, .78) + (200,), width=S(3))
        for x in range(int(xl) + 6, int(xr) - 4, 13):
            d.arc(box(x-6, y-7, x+6, y+7), 0, 180, fill=shade(roof_c, 1.12) + (160,), width=S(2))
    # vertente lateral do telhado
    d.polygon(pts([(cx+78, 96), (cx-8, 30), (cx+24, 18), (cx+104, 78)]), fill=shade(roof_c, .72) + (255,))
    for row in range(5):
        t = row / 5
        d.line(pts([(cx+78-86*t, 96-66*t), (cx+104-80*t, 78-60*t)]),
               fill=shade(roof_c, .58) + (180,), width=S(3))
    d.line(pts([(cx-8, 30), (cx+24, 18)]), fill=shade(roof_c, 1.18) + (255,), width=S(7))
    d.line(pts([(cx-94, 96), (cx+78, 96)]), fill=shade(roof_c, .62) + (255,), width=S(6))
    d.rectangle(box(cx-78, 92, cx+62, 104), fill=(90, 70, 55, 70))
    d.line(pts(roof + [roof[0]]), fill=shade(roof_c, .55) + (160,), width=S(3), joint="curve")
    # chaminé
    d.rectangle(box(cx+34, 30, cx+52, 66), fill=shade(wall, .92) + (255,))
    d.rectangle(box(cx+31, 24, cx+55, 33), fill=shade(roof_c, .8) + (255,))
    # porta de madeira com tábuas, ferragens e degrau
    dx = cx - 14
    d.rounded_rectangle(box(dx-17, 116, dx+17, 186), radius=S(7), fill=(104, 70, 44, 255))
    for i in range(-12, 16, 8):
        d.line(pts([(dx+i, 120), (dx+i, 184)]), fill=(84, 54, 34, 255), width=S(2))
    d.ellipse(box(dx+7, 148, dx+13, 154), fill=(46, 38, 30, 255))
    d.rectangle(box(dx-23, 184, dx+23, 192), fill=(158, 146, 130, 255))
    # janelas com portadas, vidro com reflexo e floreira
    for wx in (cx-58, cx+34):
        d.rectangle(box(wx-16, 112, wx+16, 146), fill=(250, 248, 240, 255))
        vgrad(img, (S(wx-12), S(116), S(wx+12), S(142)), (168, 205, 222), (96, 138, 164))
        d = ImageDraw.Draw(img, "RGBA")
        d.polygon(pts([(wx-12, 142), (wx+2, 116), (wx+10, 116), (wx-4, 142)]), fill=(255, 255, 255, 70))
        d.line(pts([(wx, 116), (wx, 142)]), fill=(250, 248, 240, 255), width=S(3))
        for sx in (wx-30, wx+17):
            d.rectangle(box(sx, 110, sx+13, 148), fill=shutter + (255,))
            for yy in range(114, 146, 6):
                d.line(pts([(sx+2, yy), (sx+11, yy)]), fill=shade(shutter, .75) + (255,), width=S(2))
        d.rectangle(box(wx-18, 146, wx+18, 156), fill=(122, 84, 56, 255))
        for _ in range(16):
            x = rng.uniform(wx-16, wx+14)
            d.ellipse(box(x, 140, x+6, 148), fill=(74, 128, 66, 255))
            d.ellipse(box(x+1, 139, x+5, 144),
                      fill=rng.choice([(220, 84, 92), (240, 150, 90), (246, 220, 130)]) + (255,))
    if flip:
        img = img.transpose(Image.FLIP_LEFT_RIGHT)
    save(img, name, w, h)

# ---------------------------------------------------------------- árvores
def foliage(d, cx, cy, r, base, n=90):
    for _ in range(n):
        a, f = rng.uniform(0, math.tau), math.sqrt(rng.random())
        x, y = cx + r*f*math.cos(a), cy + r*.82*f*math.sin(a)
        rr = rng.uniform(r*.16, r*.34)
        light = .72 + .55 * (1 - f) + (0.22 if y < cy else 0)
        d.ellipse(box(x-rr, y-rr*.8, x+rr, y+rr*.8), fill=shade(base, light) + (235,))

def make_tree(name, kind):
    w, h = 150, 190
    img = canvas(w, h)
    d = ImageDraw.Draw(img, "RGBA")
    soft_shadow(img, w/2 + 8, h - 10, 44, 9, 90)
    d = ImageDraw.Draw(img, "RGBA")
    if kind == "pinheiro":
        d.polygon(pts([(70, 188), (78, 188), (76, 96), (72, 96)]), fill=(96, 68, 46, 255))
        for i in range(8):
            d.line(pts([(73, 180-i*11), (76, 172-i*11)]), fill=(74, 50, 34, 255), width=S(2))
        foliage(d, 75, 62, 62, (52, 104, 62), 120)
        foliage(d, 75, 44, 44, (62, 118, 70), 70)
    elif kind == "oliveira":
        d.polygon(pts([(66, 188), (86, 188), (80, 128), (84, 104), (72, 118), (66, 140)]),
                  fill=(110, 88, 66, 255))
        for i in range(7):
            d.line(pts([(70+i*2, 184), (74+i, 132)]), fill=(86, 66, 48, 200), width=S(2))
        foliage(d, 75, 82, 58, (104, 138, 92), 110)
        for _ in range(26):
            x, y = rng.uniform(34, 116), rng.uniform(44, 112)
            d.ellipse(box(x, y, x+4, y+5), fill=(70, 88, 58, 255))
    else:  # frondosa
        d.polygon(pts([(69, 188), (82, 188), (78, 116), (92, 88), (80, 92), (75, 78),
                       (68, 94), (54, 86), (68, 112)]), fill=(100, 70, 48, 255))
        foliage(d, 75, 70, 64, (66, 128, 70), 130)
        for _ in range(18):
            x, y = rng.uniform(30, 120), rng.uniform(34, 104)
            d.ellipse(box(x, y, x+5, y+5), fill=rng.choice([(216, 96, 84), (240, 170, 90)]) + (255,))
    save(img, name, w, h)

def make_props():
    # arbusto
    img = canvas(90, 64); d = ImageDraw.Draw(img, "RGBA")
    soft_shadow(img, 48, 58, 34, 6, 80); d = ImageDraw.Draw(img, "RGBA")
    foliage(d, 45, 36, 38, (70, 126, 70), 70)
    for _ in range(14):
        x, y = rng.uniform(14, 76), rng.uniform(12, 50)
        d.ellipse(box(x, y, x+5, y+5), fill=rng.choice([(238, 160, 170), (250, 240, 200)]) + (255,))
    save(img, "arbusto.png", 90, 64)
    # rochas
    img = canvas(100, 64); d = ImageDraw.Draw(img, "RGBA")
    soft_shadow(img, 52, 56, 40, 7, 85); d = ImageDraw.Draw(img, "RGBA")
    for (x, y, r) in [(34, 42, 24), (62, 38, 30), (80, 48, 18)]:
        d.polygon(pts([(x-r, y+12), (x-r*.6, y-r*.7), (x+r*.2, y-r), (x+r, y-r*.3), (x+r*.8, y+12)]),
                  fill=(148, 146, 140, 255))
        d.polygon(pts([(x-r*.6, y-r*.7), (x+r*.2, y-r), (x+r*.1, y)]), fill=(176, 174, 166, 255))
    save(img, "rochas.png", 100, 64)
    # barril + caixas
    img = canvas(90, 80); d = ImageDraw.Draw(img, "RGBA")
    soft_shadow(img, 45, 72, 34, 6, 85); d = ImageDraw.Draw(img, "RGBA")
    d.rounded_rectangle(box(12, 26, 44, 72), radius=S(9), fill=(138, 96, 60, 255))
    for yy in (36, 54):
        d.line(pts([(12, yy), (44, yy)]), fill=(70, 62, 58, 255), width=S(4))
    for i in range(16, 44, 7):
        d.line(pts([(i, 28), (i, 70)]), fill=(112, 76, 46, 255), width=S(2))
    d.rectangle(box(46, 44, 82, 72), fill=(164, 124, 80, 255))
    d.line(pts([(46, 44), (82, 72)]), fill=(128, 94, 58, 255), width=S(4))
    d.line(pts([(82, 44), (46, 72)]), fill=(128, 94, 58, 255), width=S(4))
    save(img, "props.png", 90, 80)
    # vedação
    img = canvas(160, 56); d = ImageDraw.Draw(img, "RGBA")
    for yy in (22, 38):
        d.line(pts([(2, yy), (158, yy-4)]), fill=(140, 104, 70, 255), width=S(5))
    for x in range(8, 160, 24):
        d.rounded_rectangle(box(x, 8, x+7, 52), radius=S(3), fill=(152, 114, 78, 255))
        d.polygon(pts([(x, 10), (x+3.5, 2), (x+7, 10)]), fill=(152, 114, 78, 255))
    save(img, "vedacao.png", 160, 56)
    # tufo de erva
    img = canvas(56, 40); d = ImageDraw.Draw(img, "RGBA")
    for _ in range(30):
        x = rng.uniform(6, 50); hh = rng.uniform(10, 26); lean = rng.uniform(-7, 7)
        d.line(pts([(x, 40), (x + lean, 40 - hh)]),
               fill=shade((86, 140, 74), rng.uniform(.85, 1.2)) + (215,), width=5)
    save(img, "tufo.png", 56, 40)

# ---------------------------------------------------------------- colonos
PEOPLE = [
    # nome, pele, cabelo, roupa, calças/saia, lenço/chapéu
    ("rosa", (238, 190, 158), (70, 44, 30), (196, 84, 96), (120, 66, 84), "lenco"),
    ("zemanel", (222, 168, 130), (44, 34, 28), (72, 104, 150), (74, 78, 92), "chapeu"),
    ("helena", (246, 202, 170), (150, 104, 56), (232, 164, 84), (168, 96, 70), "none"),
    ("andre", (210, 152, 116), (30, 26, 24), (84, 140, 96), (96, 84, 70), "boina"),
]

def make_person(key, skin, hair, cloth, bottom, hat):
    # folha 4 frames de andar, cada 64x84
    fw, fh = 64, 84
    img = canvas(fw * 4, fh)
    for f in range(4):
        ox = f * fw
        d = ImageDraw.Draw(img, "RGBA")
        swing = math.sin(f / 4 * math.tau)
        bob = abs(math.cos(f / 4 * math.tau)) * 2.2
        cx, ground = ox + 32, 80
        soft_shadow(img, cx, ground + 1, 15, 4, 80)
        d = ImageDraw.Draw(img, "RGBA")
        hip_y = ground - 30 - bob
        # pernas com sapatos
        for sgn, ph in [(1, swing), (-1, -swing)]:
            foot_x = cx + ph * 11
            foot_y = ground - max(0.0, ph) * 4
            knee_x = cx + ph * 6 + sgn * 2
            d.line(pts([(cx + sgn * 4, hip_y), (knee_x, (hip_y + foot_y) / 2), (foot_x, foot_y - 3)]),
                   fill=bottom + (255,), width=S(8), joint="curve")
            d.rounded_rectangle(box(foot_x - 4, foot_y - 5, foot_x + 8, foot_y),
                                radius=S(3), fill=(66, 48, 38, 255))
        # tronco (camisa/vestido com sombra e cinto)
        sh_y = hip_y - 24
        d.polygon(pts([(cx-11, sh_y), (cx+11, sh_y), (cx+13, hip_y+4), (cx-13, hip_y+4)]),
                  fill=cloth + (255,))
        d.polygon(pts([(cx+4, sh_y), (cx+11, sh_y), (cx+13, hip_y+4), (cx+5, hip_y+4)]),
                  fill=shade(cloth, .82) + (255,))
        d.rectangle(box(cx-12, hip_y-2, cx+12, hip_y+3), fill=shade(cloth, .62) + (255,))
        # braços a balançar (manga + mão)
        for sgn, ph in [(1, -swing), (-1, swing)]:
            hx, hy = cx + sgn * 15 + ph * 7, hip_y - 4 + abs(ph) * 2
            d.line(pts([(cx + sgn * 10, sh_y + 3), (cx + sgn * 15, (sh_y + hy) / 2), (hx, hy)]),
                   fill=shade(cloth, .9) + (255,), width=S(7), joint="curve")
            d.ellipse(box(hx-4, hy-3, hx+4, hy+5), fill=skin + (255,))
        # cabeça, cabelo, rosto
        hy = sh_y - 12
        d.ellipse(box(cx-10, hy-11, cx+10, hy+11), fill=skin + (255,))
        d.pieslice(box(cx-11, hy-13, cx+11, hy+9), 180, 360, fill=hair + (255,))
        if hat == "lenco":
            d.pieslice(box(cx-12, hy-14, cx+12, hy+8), 170, 370, fill=(214, 90, 100, 255))
            d.ellipse(box(cx+7, hy-13, cx+15, hy-5), fill=(196, 74, 86, 255))
        elif hat == "chapeu":
            d.ellipse(box(cx-17, hy-10, cx+17, hy-2), fill=(216, 188, 130, 255))
            d.rounded_rectangle(box(cx-10, hy-19, cx+10, hy-7), radius=S(5), fill=(226, 198, 142, 255))
            d.rectangle(box(cx-10, hy-11, cx+10, hy-7), fill=(140, 96, 60, 255))
        elif hat == "boina":
            d.ellipse(box(cx-12, hy-16, cx+13, hy-6), fill=(92, 96, 110, 255))
        else:
            d.ellipse(box(cx-13, hy-6, cx-7, hy+14), fill=hair + (255,))
            d.ellipse(box(cx+7, hy-6, cx+13, hy+14), fill=hair + (255,))
        for ex in (-4, 4):
            d.ellipse(box(cx+ex-1.4, hy-1, cx+ex+1.4, hy+2), fill=(40, 32, 28, 255))
        d.arc(box(cx-4, hy+2, cx+4, hy+8), 15, 165, fill=(150, 90, 80, 255), width=S(2))
        d.ellipse(box(cx-9, hy+2, cx-4, hy+6), fill=(240, 150, 140, 110))
        d.ellipse(box(cx+4, hy+2, cx+9, hy+6), fill=(240, 150, 140, 110))
    save(img, f"colono_{key}.png", fw * 4, fh)

if __name__ == "__main__":
    make_background()
    make_house("casa1.png", (248, 242, 228), (186, 92, 64), (74, 116, 140))
    make_house("casa2.png", (246, 232, 204), (172, 78, 56), (96, 138, 92), flip=True)
    make_tree("pinheiro.png", "pinheiro")
    make_tree("oliveira.png", "oliveira")
    make_tree("frondosa.png", "frondosa")
    make_props()
    for p in PEOPLE:
        make_person(*p)
    print("arte gerada em", os.path.abspath(OUT))
