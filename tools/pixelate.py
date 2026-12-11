import glob, os, random
from PIL import Image, ImageFilter, ImageDraw

SRC, MASKS, OUT = 'inspo', 'inspo-masks', 'inspo-pixelated'
BOXES = {
    '01': [(0, 0, 1, 1)], '02': [(0.05, 0.03, 0.9, 0.97)], '04': [(0.28, 0, 0.78, 0.38)],
    '05': [(0, 0, 1, 0.88)], '16': [(0, 0, 1, 1)], '18': [(0.3, 0.42, 0.75, 0.86)],
    '20': [(0, 0, 1, 1)], '31': [(0, 0.06, 1, 1)], '34': [(0, 0.07, 1, 1)], '36': [(0.04, 0.06, 0.96, 0.96)],
    '42': [(0.1, 0.08, 0.95, 0.72), (0.05, 0.75, 0.3, 0.98), (0.7, 0.75, 0.95, 0.98)],
    '46': [(0, 0.06, 1, 1)], '47': [(0.03, 0.06, 0.97, 0.97)],
    '50': [(0, 0, 1, 1)], '53': [(0, 0, 1, 0.36)], '54': [(0, 0, 1, 1)], '64': [(0, 0, 1, 1)], '69': [(0, 0, 1, 1)], '67': [(0.8, 0.35, 1, 0.62)], '51': [(0.02, 0.06, 0.95, 0.97)], '76': [(0.62, 0.76, 0.81, 0.97)],
}
FACE_FIX = {'50': 60, '54': 70}
SKIP = {'03', '41', '55', '52', '57', '60', '61', '63', '66', '71'}
os.makedirs(OUT, exist_ok=True)
FACE = {l.split()[0].rsplit('.', 1)[0]: int(l.split()[1]) for l in open(os.path.join(MASKS, 'facewidths.txt')) if l.strip()}
FACE.update(FACE_FIX)
for f in sorted(glob.glob(SRC + '/*.[jp][pn]g')):
    n = os.path.splitext(os.path.basename(f))[0]
    im = Image.open(f).convert('RGB')
    W, H = im.size
    if n in SKIP:
        im.save(os.path.join(OUT, os.path.basename(f))); continue
    mask = Image.open(os.path.join(MASKS, n + '.png')).convert('L').resize((W, H))
    d = ImageDraw.Draw(mask)
    for b in BOXES.get(n, []):
        d.rectangle((b[0] * W, b[1] * H, b[2] * W, b[3] * H), fill=255)
    block = max(6, round(W / 60), round(FACE.get(n, 0) / 6.5))
    gw, gh = -(-W // block), -(-H // block)
    grown = mask.filter(ImageFilter.MaxFilter(block // 2 * 2 + 1))
    cov = grown.resize((gw, gh), Image.BOX)
    rnd = random.Random(n)
    keep = Image.new('L', (gw, gh), 0)
    kp = keep.load(); cp = cov.load()
    for y in range(gh):
        for x in range(gw):
            v = cp[x, y] / 255
            if v > 0.9 or (v > 0.12 and rnd.random() < v * 1.15):
                kp[x, y] = 255
    keep = keep.resize((gw * block, gh * block), Image.NEAREST).crop((0, 0, W, H))
    mosaic = im.resize((gw, gh), Image.BOX).resize((gw * block, gh * block), Image.NEAREST).crop((0, 0, W, H))
    Image.composite(mosaic, im, keep).save(os.path.join(OUT, os.path.basename(f)), quality=90)
print('done')
