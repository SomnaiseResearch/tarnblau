"""Builds the README animation page: a 14 second loop in the Tarnblau pixel style (720x405), driven by CSS keyframes.

Usage: python3 scripts/readme-animation/build.py <out dir>   (render.sh in this folder runs every step)
"""
import random
import sys
from pathlib import Path

WEB = Path(__file__).resolve().parents[2] / 'apps' / 'web'
A = (WEB / 'public' / 'assets').as_uri()
F = (WEB / 'src' / 'fonts').as_uri()
OUT = Path(sys.argv[1])
T = 14.0
W, H = 720, 405
random.seed(7)
css, html = [], []


def pct(t: float) -> str:
    return f'{max(0.0, min(100.0, t / T * 100)):.3f}%'


def anim(name: str, stops: list[tuple[float, str]]) -> str:
    """Keyframes from (seconds, declarations); holds the first and last values outside the stops."""
    frames = [f'0% {{ {stops[0][1]} }}'] + [f'{pct(t)} {{ {d} }}' for t, d in stops] + [f'100% {{ {stops[-1][1]} }}']
    css.append(f'@keyframes {name} {{ {" ".join(frames)} }}')
    return f'animation: {name} {T}s linear infinite both;'


# Stars that twinkle out of step.
for i in range(18):
    x, y, s = random.randint(10, W - 10), random.randint(8, 230), random.choice([2, 2, 3, 4])
    period = random.uniform(1.4, 3.2)
    on = random.uniform(0, period)
    stops, t = [], 0.0
    while t <= T:
        stops += [(t, 'opacity:.25'), (min(T, t + on), 'opacity:1'), (min(T, t + period * 0.8), 'opacity:.3')]
        t += period
    stops = sorted({round(a, 3): b for a, b in stops}.items())
    html.append(f'<i class="star" style="left:{x}px;top:{y}px;width:{s}px;height:{s}px;{anim(f"tw{i}", stops)}"></i>')

# Cross-shaped stars as in the hero scene.
for i, (x, y) in enumerate([(70, 40), (300, 60), (520, 30), (650, 120), (180, 150), (430, 130)]):
    period = [2.8, 3.5, 4.666, 2.8, 3.5, 7.0][i]
    stops = []
    t = 0.0
    while t < T - 0.01:
        stops += [(round(t, 3), 'opacity:.35'), (round(t + period / 2, 3), 'opacity:1')]
        t += period
    stops.append((T, 'opacity:.35'))
    html.append(f'<svg class="cross" style="left:{x}px;top:{y}px;{anim(f"cr{i}", stops)}" viewBox="0 0 5 5" '
                'shape-rendering="crispEdges"><path fill="#9db8fa" d="M2 0h1v5H2zM0 2h5v1H0z"/></svg>')

# Cloud bands that drift a little and come back, so the loop stays seamless.
for i, (x, y, w) in enumerate([(40, 70, 120), (380, 52, 160), (560, 160, 110), (120, 190, 90)]):
    stops = [(0, 'transform:translateX(0)'), (7.0, f'transform:translateX({-18 if i % 2 else 18}px)'), (T, 'transform:translateX(0)')]
    html.append(f'<i class="cloud" style="left:{x}px;top:{y}px;width:{w}px;{anim(f"cl{i}", stops)}"></i>')

# Hills: stepped silhouettes in the teal greens of the hero scene, drawn on a 5 px grid.
def hill(colour, base, amp, seed):
    rnd = random.Random(seed)
    cells, y = [], base
    for x in range(0, W, 5 * rnd.randint(3, 6)):
        y = max(base - amp, min(base + amp, y + rnd.choice([-5, 0, 5])))
        cells.append((x, y))
    d = ''.join(f'M{x} {y}h{W}v{H}H{x}z' for x, y in cells)
    return f'<path fill="{colour}" d="{d}"/>'
html.append(f'<svg class="ground" viewBox="0 0 {W} {H}" shape-rendering="crispEdges">'
            f'{hill("#203f4b", 330, 10, 1)}{hill("#284c55", 348, 8, 2)}{hill("#305b60", 366, 6, 3)}{hill("#355b65", 386, 4, 4)}</svg>')

# Forget-me-nots from the mark, on stems, swaying slowly.
mark = Path(f"{WEB}/public/assets/mark.svg").read_text(encoding="utf-8")
flower = mark[mark.index('<g'):mark.index('</g>') + 4]
for i, (x, size, period) in enumerate([(26, 44, 3.5), (92, 30, 4.666), (590, 36, 2.8), (650, 48, 3.5), (612, 26, 7.0), (140, 24, 2.8)]):
    stem = size * 1.1
    stops = [(0, 'transform:rotate(-3deg)')]
    t = 0.0
    while t < T - 0.01:
        stops += [(round(t + period / 2, 3), 'transform:rotate(3deg)'), (round(min(T, t + period), 3), 'transform:rotate(-3deg)')]
        t += period
    html.append(f'<div class="flower" style="left:{x}px;width:{size}px;height:{size + stem}px;{anim(f"fl{i}", stops)}">'
                f'<svg viewBox="3 3 19 18" style="width:{size}px;height:{size * 18 / 19:.1f}px">{flower}</svg>'
                f'<i class="stem" style="height:{stem}px;left:{size / 2 - 2:.0f}px"></i></div>')

# Intro and outro brand, centred. The first and last frames are identical, so the loop is seamless.
brand = anim('brand', [(0, 'opacity:1;transform:translateY(0)'), (1.6, 'opacity:1;transform:translateY(0)'),
                       (2.2, 'opacity:0;transform:translateY(-24px)'), (10.9, 'opacity:0;transform:translateY(16px)'),
                       (11.5, 'opacity:1;transform:translateY(0)')])
label = anim('label', [(0, 'opacity:1'), (1.6, 'opacity:1'), (2.0, 'opacity:0'), (13.4, 'opacity:0'), (14.0, 'opacity:1')])
tagline = anim('tagline', [(0, 'opacity:0;transform:translateY(8px)'), (11.4, 'opacity:0;transform:translateY(8px)'),
                           (12.0, 'opacity:1;transform:translateY(0)'), (13.3, 'opacity:1;transform:translateY(0)'),
                           (13.8, 'opacity:0;transform:translateY(0)')])
html.append(f'''<div class="brand" style="{brand}">
  <img class="mark" src="{A}/mark.svg" alt="">
  <div class="word">Tarnblau</div>
</div>
<div class="label" style="{label}">Open source · developed in Germany</div>
<div class="tagline" style="{tagline}">Disappear from data broker lists.<br><span>Automatically.</span></div>''')

# Small header while the story runs.
header = anim('header', [(0, 'opacity:0'), (2.0, 'opacity:0'), (2.5, 'opacity:1'), (10.6, 'opacity:1'), (11.0, 'opacity:0')])


# Three broker cards with a synthetic record each.
cards = [
    ('People search · DE', ['Erika Mustermann', 'Musterstraße 1, Berlin', '+49 30 5550123']),
    ('Address trader · AT', ['Erika Mustermann', 'Musterstraße 1, Berlin', 'born 1987']),
    ('Business contacts · EU', ['Erika Mustermann', 'erika@example.org', 'Sales manager']),
]
card_w, card_h, top = 204, 136, 112
lefts = [30, 258, 486]
drop_at = [4.15, 4.95, 5.75]
gone_at = [6.9, 7.7, 8.5]
for i, (title, lines) in enumerate(cards):
    x = lefts[i]
    show = anim(f'card{i}', [(0, 'opacity:0;transform:translateY(18px)'), (2.4 + i * 0.25, 'opacity:0;transform:translateY(18px)'),
                             (2.9 + i * 0.25, 'opacity:1;transform:translateY(0)'), (10.5, 'opacity:1;transform:translateY(0)'),
                             (11.0, 'opacity:0;transform:translateY(-10px)')])
    text = anim(f'text{i}', [(0, 'opacity:1'), (gone_at[i], 'opacity:1'), (gone_at[i] + 0.25, 'opacity:0')])
    chips = [
        ('Listed', 'listed', [(0, 'opacity:1'), (drop_at[i] + 0.35, 'opacity:1'), (drop_at[i] + 0.5, 'opacity:0')]),
        ('Request sent', 'sent', [(0, 'opacity:0'), (drop_at[i] + 0.35, 'opacity:0'), (drop_at[i] + 0.5, 'opacity:1'),
                                 (gone_at[i] + 1.0, 'opacity:1'), (gone_at[i] + 1.15, 'opacity:0')]),
        ('Deleted', 'deleted', [(0, 'opacity:0'), (gone_at[i] + 1.0, 'opacity:0'), (gone_at[i] + 1.15, 'opacity:1')]),
    ]
    check = (f'<svg class="check" style="{anim(f"ok{i}", [(0, "opacity:0;transform:scale(.6)"), (gone_at[i] + 1.1, "opacity:0;transform:scale(.6)"), (gone_at[i] + 1.3, "opacity:1;transform:scale(1)")])}" '
             'viewBox="0 0 9 7" shape-rendering="crispEdges"><path fill="#4f9a7d" d="M7 0h2v2H7zM6 2h2v1H6zM5 3h2v1H5zM0 3h2v1H0zM1 4h2v1H1zM4 4h2v1H4zM2 5h3v1H2zM3 6h1v1H3z"/></svg>')
    chip_html = ''.join(f'<span class="chip {cls}" style="{anim(f"chip{i}{cls}", stops)}">{label_}</span>'
                        for label_, cls, stops in chips)
    # Pixels that take the place of the record and then scatter.
    pixels = []
    for r in range(7):
        for c in range(22):
            delay = random.uniform(0.15, 1.0)
            colour = random.choice(['#c7d7fd', '#9db8fa', '#e4ecff', '#9fb0cc', '#6f95f3'])
            start = gone_at[i]
            stops = [(0, 'opacity:0;transform:scale(1)'), (start, 'opacity:0;transform:scale(1)'),
                     (start + 0.12, 'opacity:1;transform:scale(1)'), (start + delay, 'opacity:1;transform:scale(1)'),
                     (start + delay + 0.35, 'opacity:0;transform:scale(0)')]
            pixels.append(f'<i class="px" style="left:{c * 8}px;top:{r * 8}px;background:{colour};{anim(f"p{i}_{r}_{c}", stops)}"></i>')
    html.append(f'''<div class="card" style="left:{x}px;top:{top}px;width:{card_w}px;height:{card_h}px;{show}">
  <div class="title">{title}</div>
  <div class="record"><div style="{text}"><b>{lines[0]}</b><br>{lines[1]}<br>{lines[2]}</div><div class="pixels">{"".join(pixels)}</div>{check}</div>
  <div class="chips">{chip_html}</div>
</div>''')
    # The letter the swallow drops into this card.
    cx = x + card_w / 2 - 14
    letter = anim(f'letter{i}', [(0, 'opacity:0;transform:translate(0,0)'), (drop_at[i] - 0.05, 'opacity:0;transform:translate(0,0)'),
                                 (drop_at[i], 'opacity:1;transform:translate(0,0)'),
                                 (drop_at[i] + 0.4, 'opacity:1;transform:translate(0,58px)'),
                                 (drop_at[i] + 0.55, 'opacity:0;transform:translate(0,64px)')])
    html.append(f'<svg class="letter" style="left:{cx}px;top:78px;{letter}" viewBox="0 0 14 10" shape-rendering="crispEdges">'
                '<path fill="#e4ecff" d="M0 0h14v10H0z"/><path fill="#2f5fdb" d="M0 0h14v1H0zM0 9h14v1H0zM0 0h1v10H0zM13 0h1v10h-1z'
                'M1 1h2v1H1zM3 2h2v1H3zM5 3h4v1H5zM9 2h2v1H9zM11 1h2v1h-2z"/><path fill="#f2c14e" d="M6 5h2v2H6z"/></svg>')

# The swallow crosses above the cards, dropping one letter per card.
path = [(3.2, -140, 70), (4.15, lefts[0] + card_w / 2 - 63, 22), (4.95, lefts[1] + card_w / 2 - 63, 30),
        (5.75, lefts[2] + card_w / 2 - 63, 18), (6.6, 760, -20)]
stops = [(0, 'transform:translate(-140px,70px)')] + [(t, f'transform:translate({px}px,{py}px)') for t, px, py in path]
html.append(f'<img class="bird" src="{A}/pixel-kurier.svg" style="{anim("bird", stops)}" alt="">')

# Progress under the cards, as on the dashboard.
prog = anim('prog', [(0, 'opacity:0'), (3.2, 'opacity:0'), (3.7, 'opacity:1'), (10.5, 'opacity:1'), (11.0, 'opacity:0')])
blocks = []
for b in range(30):
    filled_at = gone_at[min(b // 10, 2)] + 1.05 + (b % 10) * 0.03
    blocks.append(f'<i class="blk" style="{anim(f"b{b}", [(0, "background:#2b4675"), (filled_at, "background:#2b4675"), (filled_at + 0.05, "background:#6f95f3")])}"></i>')
numbers = []
for k, value in enumerate(['0', '33', '67', '100']):
    on = 0 if k == 0 else gone_at[k - 1] + 1.35
    off = gone_at[k] + 1.35 if k < 3 else T
    numbers.append(f'<span style="{anim(f"n{k}", [(0, "opacity:0" if k else "opacity:1"), (on, "opacity:0" if k else "opacity:1"), (on + 0.05, "opacity:1"), (off, "opacity:1"), (off + 0.05, "opacity:0" if k < 3 else "opacity:1")])}">{value}<small>%</small></span>')
html.append(f'''<div class="progress" style="{prog}">
  <div class="plabel">Your progress</div><div class="pnum">{"".join(numbers)}</div>
  <div class="blocks">{"".join(blocks)}</div>
</div>''')

page = f'''<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: DM; src: url({F}/dm-sans-latin-wght-normal.woff2) format('woff2'); font-weight: 100 1000; }}
@font-face {{ font-family: DM; src: url({F}/dm-sans-latin-ext-wght-normal.woff2) format('woff2'); font-weight: 100 1000; unicode-range: U+0100-024F, U+1E00-1EFF; }}
@font-face {{ font-family: Pix; src: url({F}/pixelify-sans-latin-600-normal.woff2) format('woff2'); font-weight: 600; }}
* {{ box-sizing: border-box; margin: 0; }}
html, body {{ width: {W}px; height: {H}px; overflow: hidden; background: #071326; }}
.stage {{ position: relative; width: {W}px; height: {H}px; overflow: hidden; font-family: DM, sans-serif;
  background: radial-gradient(rgba(159,176,204,.16) 1px, transparent 1.3px) 0 0/16px 16px, linear-gradient(#071326, #0b1a33 55%, #132545); }}
.star {{ position: absolute; background: #c7d7fd; }}
.meadow {{ position: absolute; left: 0; bottom: 0; width: {W}px; image-rendering: pixelated; }}
.brand {{ position: absolute; left: 0; right: 0; top: 92px; text-align: center; }}
.brand .mark {{ width: 96px; height: 96px; image-rendering: pixelated; }}
.brand .word {{ color: #fff; font-weight: 640; font-size: 54px; letter-spacing: -1px; margin-top: 6px; }}
.label {{ position: absolute; left: 0; right: 0; top: 268px; text-align: center; font-family: Pix; color: #9db8fa; font-size: 16px; letter-spacing: .5px; }}
.tagline {{ position: absolute; left: 0; right: 0; top: 262px; text-align: center; color: #fff; font-weight: 600; font-size: 25px; line-height: 1.25; }}
.tagline span {{ color: #9db8fa; }}
.header {{ position: absolute; left: 24px; top: 20px; display: flex; align-items: center; gap: 10px; color: #fff; font-size: 21px; font-weight: 640; }}
.header img {{ width: 34px; height: 34px; image-rendering: pixelated; }}
.card {{ position: absolute; background: #f4f7ff; border-radius: 12px; padding: 14px 16px; box-shadow: 0 10px 30px rgba(7,19,38,.45); }}
.title {{ font-family: Pix; font-size: 14px; letter-spacing: .6px; color: #2b4675; }}
.record {{ position: relative; margin-top: 10px; height: 56px; font-size: 13px; line-height: 18px; color: #132545; }}
.record b {{ font-weight: 650; }}
.pixels {{ position: absolute; left: 0; top: 0; }}
.px {{ position: absolute; width: 8px; height: 8px; }}\n.check {{ position: absolute; left: 70px; top: 6px; width: 36px; height: 28px; transform-origin: 50% 50%; }}
.chips {{ position: relative; margin-top: 14px; height: 22px; }}
.chip {{ position: absolute; left: 0; top: 0; font-family: Pix; font-size: 13px; letter-spacing: .8px; padding: 3px 9px; border-radius: 6px; }}
.chip.listed {{ background: #fdf0c8; color: #7a5a06; }}
.chip.sent {{ background: #e4ecff; color: #2f5fdb; }}
.chip.deleted {{ background: #dcefe6; color: #2f6b57; }}
.letter {{ position: absolute; width: 28px; height: 20px; }}\n.cross {{ position: absolute; width: 10px; height: 10px; }}\n.cloud {{ position: absolute; height: 6px; background: rgba(43,70,117,.55); }}\n.ground {{ position: absolute; inset: 0; width: {W}px; height: {H}px; }}\n.flower {{ position: absolute; bottom: -6px; transform-origin: 50% 100%; }}\n.flower svg {{ display: block; image-rendering: pixelated; }}\n.stem {{ position: absolute; bottom: 0; width: 4px; background: #59948b; }}
.bird {{ position: absolute; left: 0; top: 0; width: 126px; height: 81px; image-rendering: pixelated; }}
.progress {{ position: absolute; left: 30px; right: 30px; top: 266px; color: #c7d7fd; }}
.plabel {{ font-family: Pix; font-size: 14px; letter-spacing: 1.2px; color: #9db8fa; }}
.pnum {{ position: absolute; right: 0; top: -8px; width: 90px; height: 30px; }}
.pnum span {{ position: absolute; right: 0; top: 0; color: #fff; font-size: 24px; font-weight: 650; }}
.pnum small {{ font-size: 14px; color: #9db8fa; margin-left: 2px; }}
.blocks {{ display: grid; grid-template-columns: repeat(30, 1fr); gap: 4px; margin-top: 12px; }}
.blk {{ height: 9px; }}
{chr(10).join(css)}
</style></head><body><div class="stage">
{chr(10).join(html)}
</div></body></html>'''
OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'anim.html').write_text(page, encoding='utf-8')
print(f'wrote {OUT / "anim.html"}')
