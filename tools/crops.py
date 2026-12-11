from PIL import Image, ImageOps, ImageEnhance

S, O = 'inspo-pixelated/', 'public/design/img/'

def load(src):
    return Image.open(S + src).convert('RGB')

def cut(src, box):
    im = load(src)
    W, H = im.size
    return im.crop((int(box[0] * W), int(box[1] * H), int(box[2] * W), int(box[3] * H)))

def crop(src, box, out, w=700):
    im = cut(src, box)
    im.thumbnail((w, w * 2))
    im.save(O + out + '.jpg', quality=82)

def tile(src, box, out, w=360, bright=1.0):
    im = cut(src, box)
    im.thumbnail((w, w))
    if bright != 1.0:
        im = ImageEnhance.Color(ImageEnhance.Brightness(im).enhance(bright)).enhance(1.3)
    tw, th = im.size
    t = Image.new('RGB', (tw * 2, th * 2))
    t.paste(im, (0, 0)); t.paste(ImageOps.mirror(im), (tw, 0))
    t.paste(ImageOps.flip(im), (0, th)); t.paste(ImageOps.flip(ImageOps.mirror(im)), (tw, th))
    t.save(O + 'tile-' + out + '.jpg', quality=84)

crop('10.jpg', (0.15, 0.15, 0.85, 0.85), 'beads', 500)
crop('14.jpg', (0, 0, 1, 1), 'damask', 500)
crop('13.jpg', (0, 0, 0.35, 0.3), 'plaid', 400)
crop('22.jpg', (0.2, 0.13, 0.62, 0.36), 'leopard', 600)
crop('47.jpg', (0.2, 0.25, 0.8, 0.7), 'waxprint', 600)
crop('20.jpg', (0, 0, 1, 1), 'braids-grid', 900)
crop('34.jpg', (0, 0, 1, 1), 'cornroll-poster', 600)
crop('46.jpg', (0, 0, 1, 1), 'jesus-poster', 600)
crop('31.png', (0, 0, 1, 1), 'strategic-poster', 600)
crop('05.jpg', (0, 0, 1, 1), 'bayo-poster', 600)
crop('42.jpg', (0, 0, 1, 1), 'yua-poster', 600)
crop('24.jpg', (0, 0, 1, 1), 'dancehall-cd', 600)
crop('24.jpg', (0, 0, 1, 0.2), 'dancehall-type', 600)
crop('35.jpg', (0, 0, 1, 1), 'deffa-cd', 600)
crop('35.jpg', (0, 0, 1, 0.2), 'deffa-type', 600)
crop('43.jpg', (0.25, 0.05, 0.75, 0.75), 'speaker-cross', 500)
crop('04.jpg', (0, 0, 1, 1), 'car-speakers', 700)
crop('33.jpg', (0.1, 0.3, 0.9, 0.7), 'clip-shelf', 700)
crop('16.jpg', (0, 0.2, 1, 0.6), 'beauty-shelf', 600)
crop('01.jpg', (0, 0, 1, 1), 'shop', 700)
crop('48.jpg', (0, 0, 1, 1), 'lime-guy', 600)
crop('18.jpg', (0, 0, 1, 1), 'afro-salons', 500)
crop('36.jpg', (0, 0, 1, 1), 'woye-poster', 600)
for n in ['04', '06', '07', '08', '12', '13', '15', '22', '26', '28', '38', '40', '45', '49', '29', '09', '19', '17']:
    crop(n + ('.png' if n == '45' else '.jpg'), (0, 0, 1, 1), 'photo-' + n, 900)

tile('14.jpg', (0.12, 0.1, 0.75, 0.68), 'quilt')
tile('13.jpg', (0.02, 0.02, 0.3, 0.25), 'plaid', 260)
tile('13.jpg', (0.35, 0.55, 0.75, 0.8), 'blanket', 300)
tile('10.jpg', (0.05, 0.1, 0.55, 0.6), 'beads', 300, 1.35)
tile('47.jpg', (0.05, 0.4, 0.25, 0.6), 'wax', 220)
tile('20.jpg', (0, 0, 0.5, 0.5), 'braids', 420)
tile('33.jpg', (0.3, 0.4, 0.6, 0.6), 'clips', 320)
tile('22.jpg', (0.25, 0.15, 0.45, 0.25), 'leopard', 220)
tile('05.jpg', (0.1, 0.1, 0.6, 0.5), 'bayo', 300)
tile('34.jpg', (0.1, 0.2, 0.6, 0.55), 'cornroll', 300)
for n in ['52', '66', '71', '50', '51', '56', '58', '62', '65', '68', '70', '72', '73', '75', '76']:
    crop(n + ('.png' if n == '51' else '.jpg'), (0, 0, 1, 1), 'photo-' + n, 1100)
tile('57.jpg', (0.15, 0.15, 0.55, 0.5), 'satin', 300)
tile('60.jpg', (0.1, 0.1, 0.6, 0.6), 'mattress', 320)
tile('61.jpg', (0.1, 0.1, 0.6, 0.45), 'wave', 320)
tile('66.jpg', (0.15, 0.45, 0.6, 0.75), 'sunrug', 300)
print('rebuilt')
