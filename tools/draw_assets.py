"""Regenerate the project's original PNG layers with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont
import random
import sys

ROOT = Path(__file__).resolve().parents[1] / 'assets'
SCALE = 2


class Art:
    def __init__(self, width, height):
        self.size = width, height
        self.image = Image.new('RGBA', (width * SCALE, height * SCALE))
        self.pen = ImageDraw.Draw(self.image)

    def draw(self, method, coords, fill, **options):
        coords = [tuple(a * SCALE for a in p) if isinstance(p, tuple) else p * SCALE for p in coords]
        getattr(self.pen, method)(coords, fill=fill, **options)

    def box(self, coords, fill, radius=0):
        self.draw('rounded_rectangle' if radius else 'rectangle', coords, fill,
                  **({'radius': radius * SCALE} if radius else {}))

    def polygon(self, points, fill):
        self.draw('polygon', points, fill)

    def ellipse(self, coords, fill):
        self.draw('ellipse', coords, fill)

    def line(self, points, fill, width):
        self.draw('line', points, fill, width=width * SCALE, joint='curve')

    def arc(self, coords, start, end, color, width):
        self.draw('arc', coords, color, start=start, end=end, width=width * SCALE)

    def text(self, point, value, size, color):
        font = ImageFont.truetype(str(ROOT / 'fonts/NotoSansJP.ttf'), size * SCALE)
        font.set_variation_by_axes([700])
        self.pen.text(tuple(i * SCALE for i in point), value, font=font, fill=color)

    def save(self, name):
        self.image.resize(self.size, Image.Resampling.LANCZOS).save(ROOT / name, optimize=True)

    # 粗描边扁平画风（动物角色和办公室）使用的辅助方法
    def oval(self, coords, fill, width=7, outline=None):
        self.draw('ellipse', coords, fill, outline=outline or INK, width=width * SCALE)

    def card(self, coords, fill, radius=0, width=6):
        self.draw('rounded_rectangle', coords, fill, radius=radius * SCALE, outline=INK, width=width * SCALE)

    def shape(self, points, fill, width=6):
        self.draw('polygon', points, fill, outline=INK, width=width * SCALE)

    def blush(self, coords, color=(244, 128, 138, 150), blur=9):
        layer = Image.new('RGBA', self.image.size)
        ImageDraw.Draw(layer).ellipse([c * SCALE for c in coords], fill=color)
        self.image.alpha_composite(layer.filter(ImageFilter.GaussianBlur(blur * SCALE)))


INK = '#2e2a2b'


def store():
    art = Art(1920, 1080)
    for y in range(1080):
        art.box((0, y, 1919, y), (239 - y // 47, 235 - y // 130, 213 + y // 91))
    art.polygon([(0, 0), (1920, 0), (1920, 177), (0, 239)], '#254a48')
    art.polygon([(0, 205), (1920, 150), (1920, 182), (0, 240)], '#326862')
    art.polygon([(0, 223), (1920, 167), (1920, 178), (0, 234)], '#ebb57d')
    for x in (135, 515, 895, 1275, 1655):
        art.box((x, 72, x + 250, 86), '#608983', 7)
        art.box((x + 22, 71, x + 237, 77), '#e7ddad', 3)
    art.box((70, 285, 559, 790), '#71918b', 22)
    art.box((88, 303, 541, 767), '#b6d8cb', 14)
    art.polygon([(88, 611), (541, 351), (541, 409), (88, 668)], '#cce6d7')
    art.box((309, 303, 330, 767), '#71918b')
    art.box((88, 525, 542, 541), '#71918b')
    art.box((105, 350, 277, 470), '#f4d5a0', 10)
    art.text((123, 376), 'いらっしゃいませ', 17, '#365a51')
    art.line([(128, 425), (250, 425)], '#d8956a', 5)
    art.box((644, 274, 1870, 765), '#929b87', 21)
    art.box((659, 291, 1855, 753), '#bfc2a6', 13)
    palette = ['#e8aa88', '#91aea3', '#dfb676', '#a6b893', '#b1a2a0', '#e4d1ab']
    rng = random.Random(23)
    for y in (431, 563, 695):
        for x in range(684, 1821, 49):
            height = rng.randint(44, 86)
            art.box((x, y - height, x + 33, y), rng.choice(palette), 6)
            art.box((x + 5, y - height + 10, x + 28, y - height + 24), '#eee0bd', 3)
            art.line([(x + 8, y - 13), (x + 25, y - 13)], '#858f7e', 2)
        art.box((664, y, 1850, y + 17), '#708579', 3)
        art.box((664, y + 16, 1850, y + 25), '#d4cbad')
        for x in range(685, 1821, 148):
            art.box((x, y + 17, x + 31, y + 24), '#f4e7c7')
    art.box((0, 764, 1919, 1079), '#9eaa8d')
    art.line([(0, 836), (1920, 836)], '#819887', 4)
    for x in range(-400, 2200, 286):
        art.line([(960 + (x - 960) * .48, 765), (x, 1080)], '#819887', 3)
    art.save('store.png')

    art = Art(1920, 1080)
    art.polygon([(0, 686), (1800, 686), (1920, 772), (1920, 1080), (0, 1080)], '#415e58')
    art.polygon([(0, 679), (1800, 679), (1920, 768), (0, 768)], '#d9b788')
    art.box((0, 768, 1919, 784), '#9b745b')
    art.box((0, 786, 1919, 803), '#59756b')
    art.line([(0, 812), (1920, 812)], '#789082', 3)
    for x in range(44, 1920, 17):
        art.box((x, 811, x + 2, 1079), '#496861')
    art.box((105, 638, 316, 702), '#334844', 12)
    art.box((114, 642, 307, 690), '#658279', 8)
    art.polygon([(163, 640), (183, 551), (224, 551), (211, 640)], '#405751')
    art.box((116, 519, 273, 573), '#304f4d', 9)
    art.box((128, 529, 262, 561), '#91bd9f', 5)
    art.text((150, 531), 'レジ', 15, '#284941')
    art.save('counter.png')


def character(name, clerk, blink_only=False):
    skin, shade, ink = ('#f7ca9e', '#e4a784', '#473238') if clerk else ('#f3c49e', '#dfa482', '#39323d')
    hair = '#52352f' if clerk else '#343440'
    light = '#785047' if clerk else '#535260'
    jacket = '#377b66' if clerk else '#738ba7'
    outline = '#264a43' if clerk else '#3c5069'
    if name == 'aoi':
        hair, light, jacket, outline = '#622f27', '#a4604b', '#c96a4f', '#713e34'
    elif name == 'haru':
        skin, shade = '#deb08b', '#c89170'
        hair, light, jacket, outline = '#282d38', '#526171', '#478c91', '#29525a'
    art = Art(600, 820)
    art.ellipse((124, 760, 477, 811), '#314940')
    art.ellipse((121, 372, 477, 782), outline)
    art.ellipse((132, 383, 467, 776), jacket)
    art.box((128, 513, 469, 788), jacket, 57)
    art.box((254, 331, 347, 437), shade, 29)
    art.polygon([(180, 414), (254, 378), (300, 418), (346, 378), (420, 414), (379, 475), (300, 435), (221, 475)], '#f3e3ba' if clerk else '#ebe3d6')
    art.line([(300, 438), (300, 751)], outline, 5)
    art.box((302, 479, 446, 555), outline, 10)
    art.box((310, 484, 438, 541), jacket, 8)
    if clerk:
        art.box((325, 495, 422, 526), '#f2d99f', 6)
        art.text((349, 495), 'あおい' if name == 'aoi' else 'みか', 21, '#315749')
    else:
        strap = '#315a62' if name == 'haru' else '#445a77'
        art.line([(180, 435), (206, 599), (214, 749)], strap, 27)
        art.line([(421, 436), (397, 597), (386, 749)], strap, 27)
    art.line([(151, 554), (180, 632), (224, 695)], outline, 5)
    art.line([(452, 554), (417, 632), (375, 695)], outline, 5)
    if not blink_only:
        art.save(f'{name}-body.png')

    for face in ('blink',) if blink_only else ('neutral', 'smile', 'surprised', 'blink'):
        art = Art(600, 820)
        if name == 'aoi':
            art.ellipse((343, 12, 465, 133), ink)
            art.ellipse((349, 18, 458, 124), hair)
        art.ellipse((147, 54, 452, 367), ink)
        art.ellipse((155, 63, 445, 359), hair)
        if clerk:
            art.box((149, 198, 450, 345), hair, 39)
        for x in (170, 403):
            art.ellipse((x, 208, x + 35, 269), shade)
            art.arc((x + 6, 222, x + 22, 253), 0, 160, '#be896f', 3)
        art.ellipse((181, 100, 422, 364), ink)
        art.ellipse((186, 105, 417, 358), skin)
        art.ellipse((203, 264, 244, 278), '#eca782')
        art.ellipse((356, 264, 397, 278), '#eca782')
        art.arc((284, 233, 311, 271), 0, 122, '#bc826a', 3)
        if clerk:
            art.polygon([(170, 215), (160, 164), (183, 103), (236, 69), (322, 65), (380, 97), (429, 162), (422, 235),
                         (399, 211), (381, 150), (345, 126), (312, 148), (268, 166), (206, 171), (189, 220)], hair)
            art.arc((186, 85, 359, 165), 190, 327, light, 9)
            art.line([(393, 163), (410, 208), (420, 262)], light, 6)
        else:
            art.polygon([(178, 218), (160, 159), (183, 111), (175, 86), (235, 93), (249, 60), (303, 76), (342, 54),
                         (384, 83), (430, 116), (442, 168), (421, 223), (398, 178), (388, 143), (343, 128), (303, 155),
                         (267, 163), (278, 143), (216, 167), (198, 206)], hair)
            art.line([(202, 124), (249, 104), (292, 97), (323, 101)], light, 8)
            art.line([(332, 94), (370, 103), (397, 127)], light, 7)
        for x in (228, 346):
            if face == 'surprised':
                art.arc((x - 8, 178, x + 29, 199), 185, 340, ink, 6)
                art.ellipse((x - 6, 213, x + 31, 251), '#fff2d8')
                art.ellipse((x + 4, 216, x + 23, 245), ink)
            elif face in ('smile', 'blink'):
                art.line([(x - 3, 202), (x + 9, 198), (x + 26, 201)], ink, 5)
                art.arc((x - 4, 219, x + 29, 246), 184, 351, ink, 6)
            else:
                art.line([(x - 3, 201), (x + 9, 198), (x + 26, 201)], ink, 5)
                art.ellipse((x + 1, 218, x + 22, 247), ink)
                art.ellipse((x + 5, 222, x + 12, 229), '#fff3d8')
        if name == 'haru':
            for x in (207, 324):
                art.draw('rounded_rectangle', (x, 207, x + 66, 255), None,
                         radius=15 * SCALE, outline='#355568', width=5 * SCALE)
            art.line([(273, 226), (299, 222), (324, 226)], '#355568', 5)
        art.save(f'{name}-{face}.png')
    if blink_only:
        return
    for shape in ('closed', 'small', 'open'):
        art = Art(600, 820)
        if shape == 'closed':
            art.arc((275, 275, 325, 312), 14, 160, '#874c49', 5)
        else:
            bounds = (282, 285, 318, 307) if shape == 'small' else (274, 280, 326, 321)
            art.ellipse(bounds, '#784449')
            art.ellipse((285, bounds[3] - 10, 315, bounds[3] - 3), '#db897e')
        art.save(f'{name}-{shape}.png')


def bag():
    art = Art(1920, 1080)
    for y in range(1080):
        art.box((0, y, 1919, y), (38 + y // 51, 73 + y // 29, 66 + y // 30))
    for radius in range(400, 200, -48):
        art.arc((960 - radius, 472 - radius, 960 + radius, 472 + radius), 5, 353, '#5c8d77', 2)
    art.ellipse((646, 748, 1274, 883), '#315950')
    art.arc((789, 231, 1129, 561), 180, 360, '#d09c64', 34)
    art.arc((821, 242, 1097, 535), 180, 360, '#f6cd94', 20)
    art.polygon([(673, 407), (1189, 407), (1238, 779), (1123, 834), (694, 819)], '#a9734e')
    art.polygon([(673, 407), (1116, 424), (1123, 834), (694, 819)], '#eac090')
    art.polygon([(1116, 424), (1189, 407), (1238, 779), (1123, 834)], '#b8865c')
    art.line([(700, 426), (1090, 443)], '#f5d3a4', 7)
    art.arc((790, 307, 1062, 598), 0, 180, '#a97854', 21)
    art.arc((789, 307, 1056, 586), 0, 180, '#f2cb99', 17)
    art.ellipse((840, 572, 987, 719), '#4f7f68')
    art.line([(875, 647), (906, 674), (952, 610)], '#f2d6a6', 9)
    art.save('bag.png')


def reception():
    art = Art(1920, 1080)
    for y in range(1080):
        art.box((0, y, 1919, y), (235 - y // 35, 218 - y // 35, 196 - y // 42))
    art.box((0, 0, 1919, 99), '#754849')
    art.box((0, 99, 1919, 110), '#aa685e')
    art.box((105, 147, 766, 638), '#8e5c57', 10)
    art.box((120, 162, 751, 622), '#c8dcd3', 7)
    art.polygon([(120, 492), (751, 212), (751, 300), (120, 587)], '#e3eee0')
    art.box((409, 162, 429, 622), '#9c7469')
    art.box((119, 371, 752, 388), '#9c7469')
    art.polygon([(89, 155), (164, 155), (183, 521), (125, 650), (79, 650)], '#9f6d69')
    art.polygon([(728, 155), (789, 155), (814, 650), (742, 650), (711, 521)], '#9f6d69')
    art.box((1031, 193, 1470, 450), '#9d705f', 17)
    art.box((1043, 205, 1458, 438), '#f2d9ad', 11)
    art.ellipse((1266, 229, 1370, 333), '#d98a73')
    art.polygon([(1044, 393), (1141, 281), (1233, 371), (1310, 320), (1458, 423), (1458, 438), (1044, 438)], '#769c8d')
    art.box((0, 702, 1919, 1079), '#a97668')
    art.box((0, 697, 1919, 714), '#b8836b')
    art.ellipse((207, 799, 1713, 1170), '#c28373')
    art.arc((234, 818, 1688, 1157), 186, 351, '#e3ae88', 9)
    art.box((272, 586, 1640, 948), '#516e63', 54)
    art.box((303, 614, 1609, 872), '#637f71', 49)
    art.box((267, 824, 1647, 941), '#82988a', 36)
    art.box((220, 700, 363, 924), '#719082', 29)
    art.box((1557, 700, 1700, 924), '#719082', 29)
    art.ellipse((1652, 222, 1801, 287), '#ffe8b8')
    art.polygon([(1671, 212), (1785, 212), (1820, 275), (1636, 275)], '#e8b989')
    art.box((1721, 279, 1735, 672), '#79554d', 5)
    art.ellipse((1652, 655, 1816, 688), '#79554d')
    art.save('reception.png')


def teaching_props():
    art = Art(720, 500)
    art.box((61, 27, 665, 478), '#773e41', 30)
    art.box((77, 38, 643, 460), '#c68f64', 22)
    art.box((106, 63, 613, 434), '#f6e9c9', 12)
    art.box((126, 80, 593, 411), '#b8d9cc', 6)
    art.ellipse((461, 108, 547, 200), '#eed6a5')
    art.polygon([(126, 356), (255, 210), (355, 324), (473, 246), (593, 366), (593, 411), (126, 411)], '#7aaf9c')
    for x, y, color, hair in [(235, 208, '#557b73', '#513739'), (458, 216, '#b7615d', '#593943'), (350, 274, '#e4b278', '#573e42')]:
        art.ellipse((x - 58, y + 40, x + 58, 411), color)
        art.ellipse((x - 39, y - 20, x + 39, y + 60), hair)
        art.ellipse((x - 32, y, x + 32, y + 64), '#e9b58b')
        for eye in (x - 13, x + 13):
            art.ellipse((eye - 3, y + 23, eye + 3, y + 29), '#553840')
        art.arc((x - 13, y + 29, x + 13, y + 50), 10, 171, '#875351', 3)
    art.save('family-photo.png')

    art = Art(720, 500)
    art.polygon([(76, 70), (573, 34), (663, 414), (146, 468)], '#987d75')
    art.polygon([(71, 58), (564, 23), (650, 405), (143, 450)], '#fff3dd')
    art.line([(98, 76), (550, 45), (626, 386), (161, 426), (98, 76)], '#c68e8e', 7)
    art.line([(113, 94), (536, 64), (605, 372), (177, 410), (113, 94)], '#e4b3a1', 3)
    art.line([(222, 362), (291, 332), (345, 285), (391, 195), (432, 141)], '#668b65', 7)
    art.line([(342, 287), (438, 291), (504, 261)], '#668b65', 6)
    for x, y in ((273, 325), (395, 220), (470, 279)):
        art.ellipse((x - 19, y - 12, x + 3, y + 23), '#84a477')
        art.ellipse((x + 2, y - 20, x + 28, y + 1), '#91ac72')
    for x, y in ((348, 277), (428, 146), (505, 251)):
        for dx, dy in ((-22, 0), (-12, -21), (11, -21), (22, 0), (0, 20)):
            art.ellipse((x+dx-12, y+dy-13, x+dx+12, y+dy+13), '#cf777e')
        art.ellipse((x - 9, y - 9, x + 9, y + 9), '#d9a56d')
    art.save('handkerchief.png')


def mirror(points):
    return [(600 - x, y) for x, y in points]


def sheep_head(art, face):
    wool, skin = '#fffaf0', '#f5dcc0'
    for x0, x1 in ((30, 150), (450, 570)):
        art.oval((x0, 232, x1, 292), '#efcfae')
        art.ellipse((x0 + 20, 246, x1 - 20, 278), '#f3a9a9')
    puffs = [(300, 88), (220, 108), (380, 108), (162, 168), (438, 168), (140, 250), (460, 250),
             (165, 330), (435, 330), (225, 380), (375, 380), (300, 395)]
    for x, y in puffs:
        art.oval((x - 62, y - 58, x + 62, y + 58), wool)
    for x, y in puffs:
        art.ellipse((x - 55, y - 51, x + 55, y + 51), wool)
    art.ellipse((150, 110, 450, 380), wool)
    art.oval((198, 150, 402, 392), skin)
    for x, y in ((248, 160), (300, 148), (352, 160)):
        art.oval((x - 40, y - 34, x + 40, y + 34), wool)
    art.ellipse((214, 150, 386, 185), wool)
    art.blush((206, 288, 258, 322))
    art.blush((342, 288, 394, 322))
    for x in (255, 345):
        y = 262
        if face == 'neutral':
            art.ellipse((x - 12, y - 17, x + 12, y + 17), INK)
            art.ellipse((x - 6, y - 11, x + 1, y - 3), '#ffffff')
        elif face == 'smile':
            art.arc((x - 17, y - 6, x + 17, y + 22), 200, 340, INK, 6)
        elif face == 'surprised':
            art.oval((x - 17, y - 23, x + 17, y + 23), '#ffffff', 5)
            art.ellipse((x - 8, y - 6, x + 8, y + 12), INK)
            art.arc((x - 20, y - 52, x + 20, y - 28), 200, 340, INK, 5)
        else:
            art.arc((x - 16, y - 14, x + 16, y + 10), 20, 160, INK, 6)
    art.ellipse((289, 290, 311, 304), '#e58f96')


def tanuki_head(art, face):
    fur, dark, cream = '#c08a5b', '#5b3a2a', '#f6e6c8'
    for x0 in (148, 352):
        art.oval((x0, 68, x0 + 100, 168), dark)
        art.ellipse((x0 + 22, 90, x0 + 78, 146), '#8a5a3e')
    art.oval((135, 95, 465, 415), fur)
    art.polygon([(278, 98), (322, 98), (300, 142)], '#a8724a')
    patch = [(178, 252), (202, 222), (254, 218), (292, 244), (286, 292), (240, 308), (194, 294)]
    art.polygon(patch, dark)
    art.polygon(mirror(patch), dark)
    art.blush((186, 312, 246, 346))
    art.blush((354, 312, 414, 346))
    art.oval((228, 272, 372, 376), cream)
    art.oval((282, 284, 318, 308), INK, 3)
    art.line([(300, 308), (300, 324)], INK, 4)
    for x, side in ((240, -1), (360, 1)):
        y = 258
        lift = 14 if face == 'surprised' else 0
        art.line([(x - 30 * side, y - 46 - lift), (x + 20 * side, y - 40 - lift - (6 if face == 'smile' else 0))], dark, 11)
        if face == 'neutral':
            art.ellipse((x - 14, y - 15, x + 14, y + 15), '#fffaf0')
            art.ellipse((x - 8, y - 8, x + 8, y + 12), INK)
            art.ellipse((x - 4, y - 5, x + 1, y), '#ffffff')
        elif face == 'smile':
            art.arc((x - 17, y - 4, x + 17, y + 24), 200, 340, '#fffaf0', 6)
        elif face == 'surprised':
            art.ellipse((x - 19, y - 21, x + 19, y + 21), '#fffaf0')
            art.ellipse((x - 6, y - 4, x + 6, y + 9), INK)
        else:
            art.arc((x - 16, y - 12, x + 16, y + 12), 20, 160, '#fffaf0', 6)


def sheep_body(art, left=True, right=True):
    shirt = '#9cc8e8'
    art.oval((150, 400, 450, 860), shirt)
    if left:
        art.line([(188, 520), (200, 640), (232, 730)], INK, 6)
    if right:
        art.line([(412, 520), (400, 640), (368, 730)], INK, 6)
    art.shape([(238, 404), (300, 456), (362, 404), (346, 392), (300, 428), (254, 392)], '#ffffff', 5)
    art.line([(262, 440), (290, 560)], '#d9534f', 7)
    art.line([(338, 440), (310, 560)], '#d9534f', 7)
    art.card((262, 548, 338, 642), '#ffffff', 8, 5)
    art.box((276, 562, 324, 598), '#cfe3f0', 4)
    art.line([(278, 616), (322, 616)], '#a7b8c4', 4)
    art.line([(278, 628), (310, 628)], '#a7b8c4', 4)


def tanuki_body(art, left=True, right=True):
    suit = '#47506e'
    art.oval((145, 400, 455, 860), suit)
    if left:
        art.line([(184, 520), (196, 640), (228, 730)], INK, 6)
    if right:
        art.line([(416, 520), (404, 640), (372, 730)], INK, 6)
    art.shape([(246, 402), (300, 520), (354, 402)], '#ffffff', 5)
    art.shape([(288, 428), (312, 428), (320, 522), (300, 548), (280, 522)], '#d24b45', 4)
    art.card((286, 406, 314, 432), '#b93a35', 4, 4)
    art.line([(242, 404), (300, 572)], INK, 5)
    art.line([(358, 404), (300, 572)], INK, 5)
    art.shape([(370, 462), (408, 462), (389, 482)], '#ffffff', 3)
    for y in (604, 660):
        art.oval((292, y, 308, y + 16), '#2f3650', 3)


ANIMAL_COLORS = {'mei': ('#9cc8e8', '#f5dcc0'), 'tanu': ('#47506e', '#5b3a2a')}


def arm(art, points, sleeve, paw, cap=False):
    """粗描边的袖管加手掌：points 依次为肩、肘、手。cap 为前景层的断口画圆头。"""
    if cap:
        x, y = points[0]
        art.ellipse((x - 25, y - 25, x + 25, y + 25), INK)
    art.line(points, INK, 50)
    art.line(points, sleeve, 38)
    for x, y in points[:-1]:
        art.ellipse((x - 19, y - 19, x + 19, y + 19), sleeve)
    x, y = points[-1]
    art.oval((x - 27, y - 24, x + 27, y + 24), paw, 6)


def animal_poses(name, body):
    """姿势层：替换身体层的整身图，部分姿势附带画在脸前的手（front）。"""
    sleeve, paw = ANIMAL_COLORS[name]
    wave = [((410, 480), (515, 350), (552, 185)), ((410, 480), (522, 360), (578, 212))]
    for i, points in enumerate(wave):
        art = Art(600, 820)
        body(art, right=False)
        arm(art, list(points), sleeve, paw)
        art.save(f'{name}-pose-wave-{i}.png')
    for i, (lx, ly, ex) in enumerate(((48, 185, 85), (24, 210, 76))):
        art = Art(600, 820)
        body(art, left=False, right=False)
        arm(art, [(190, 480), (ex, 350), (lx, ly)], sleeve, paw)
        arm(art, [(410, 480), (600 - ex, 350), (600 - lx, ly)], sleeve, paw)
        art.save(f'{name}-pose-cheer-{i}.png')
    art = Art(600, 820)
    body(art, right=False)
    art.line([(410, 480), (520, 380), (468, 238)], INK, 50)
    art.line([(410, 480), (520, 380), (468, 238)], sleeve, 38)
    art.save(f'{name}-pose-forehead.png')
    art = Art(600, 820)
    arm(art, [(468, 238), (392, 198)], sleeve, paw, cap=True)
    art.save(f'{name}-pose-forehead-front.png')
    art = Art(600, 820)
    body(art, right=False)
    art.line([(405, 480), (428, 628)], INK, 50)
    art.line([(405, 480), (428, 628)], sleeve, 38)
    art.save(f'{name}-pose-think.png')
    art = Art(600, 820)
    arm(art, [(428, 628), (345, 402)], sleeve, paw, cap=True)
    art.save(f'{name}-pose-think-front.png')


def animal(name):
    head, body = {'mei': (sheep_head, sheep_body), 'tanu': (tanuki_head, tanuki_body)}[name]
    art = Art(600, 820)
    body(art)
    art.save(f'{name}-body.png')
    animal_poses(name, body)
    for face in ('neutral', 'smile', 'surprised', 'blink'):
        art = Art(600, 820)
        head(art, face)
        art.save(f'{name}-{face}.png')
    cy = 322 if name == 'mei' else 342
    for shape in ('closed', 'small', 'open'):
        art = Art(600, 820)
        if shape == 'closed' and name == 'mei':
            art.arc((284, cy - 16, 316, cy + 8), 20, 160, INK, 5)
        elif shape == 'closed':
            art.arc((276, cy - 22, 302, cy + 2), 20, 160, INK, 5)
            art.arc((298, cy - 22, 324, cy + 2), 20, 160, INK, 5)
        else:
            h = 9 if shape == 'small' else 19
            w = 11 if shape == 'small' else 19
            art.oval((300 - w, cy - h, 300 + w, cy + h), '#7a3b45', 4)
            if shape == 'open':
                art.ellipse((300 - 10, cy + 3, 300 + 10, cy + h - 3), '#ef8c95')
        art.save(f'{name}-{shape}.png')


def office():
    art = Art(1920, 1080)
    for y in range(780):
        art.box((0, y, 1919, y + 1), (253 - y // 90, 246 - y // 70, 206 - y // 45))
    art.box((0, 0, 1919, 58), '#efe0a8')
    art.line([(0, 58), (1920, 58)], INK, 4)
    art.box((0, 760, 1919, 1079), '#dcc293')
    art.line([(0, 760), (1920, 760)], INK, 5)
    # 窗户、百叶窗和窗外的街景
    art.card((700, 150, 1220, 560), '#ffffff', 10, 6)
    art.box((724, 174, 1196, 536), '#c4e6f3')
    for x, y, r in ((820, 240, 34), (866, 232, 44), (912, 246, 30), (1080, 300, 28), (1118, 292, 36)):
        art.ellipse((x - r, y - r * .7, x + r, y + r * .7), '#ffffff')
    rng = random.Random(7)
    for x in range(724, 1196, 58):
        top = rng.randint(360, 460)
        art.box((x, top, min(x + 50, 1196), 536), '#9fc3d6')
        for wy in range(top + 18, 520, 34):
            for wx in (x + 12, x + 30):
                if wx + 10 <= 1196:
                    art.box((wx, wy, wx + 10, wy + 14), '#e6f3f8')
    art.card((948, 174, 972, 536), '#ffffff', 0, 4)
    art.card((724, 344, 1196, 364), '#ffffff', 0, 4)
    art.card((684, 124, 1236, 176), '#f4e3b5', 8, 5)
    for y in (140, 158):
        art.line([(700, y), (1220, y)], '#d8c08a', 3)
    # 挂钟（三点）、日历、文件柜和盆栽
    art.oval((1330, 110, 1450, 230), '#ffffff', 7, '#c98e48')
    art.oval((1338, 118, 1442, 222), '#ffffff', 3)
    art.line([(1390, 170), (1390, 128)], INK, 6)
    art.line([(1390, 170), (1424, 170)], INK, 8)
    art.ellipse((1383, 163, 1397, 177), INK)
    art.card((578, 170, 678, 310), '#ffffff', 6, 5)
    art.box((581, 173, 675, 205), '#e57a6f')
    for row in range(3):
        for col in range(4):
            x, y = 594 + col * 21, 222 + row * 26
            art.box((x, y, x + 12, y + 12), '#d8c9a8' if (row, col) != (1, 2) else '#e57a6f')
    art.card((24, 470, 150, 768), '#c9d3cf', 6, 6)
    for y in (480, 576, 672):
        art.card((36, y + 8, 138, y + 86), '#dfe6e2', 4, 4)
        art.card((70, y + 40, 104, y + 52), '#8d9c96', 4, 3)
    art.shape([(1238, 660), (1326, 660), (1314, 760), (1250, 760)], '#e08b5c', 5)
    for dx, dy, r in ((-30, -36, 34), (26, -48, 36), (0, -92, 38), (-40, -110, 28), (40, -118, 30)):
        art.oval((1282 + dx - r, 640 + dy - r, 1282 + dx + r, 640 + dy + r), '#7cbf7a', 5)
    art.save('office.png')

    art = Art(1920, 1080)
    art.shape([(-10, 798), (1930, 798), (1930, 880), (-10, 880)], '#f1d7a6', 6)
    art.shape([(-10, 880), (1930, 880), (1930, 1090), (-10, 1090)], '#d7b075', 6)
    art.card((170, 760, 350, 806), '#ffffff', 4, 5)
    art.line([(196, 774), (324, 774)], '#c7c7c7', 3)
    art.line([(196, 788), (300, 788)], '#c7c7c7', 3)
    art.card((430, 740, 560, 806), '#a9d2c4', 8, 5)
    art.shape([(476, 742), (496, 700), (520, 712), (514, 742)], '#ffffff', 4)
    art.card((610, 732, 680, 806), '#ffffff', 10, 5)
    art.arc((664, 748, 704, 788), 270, 90, INK, 6)
    art.box((616, 744, 674, 762), '#9ac67a')
    art.shape([(1430, 704), (1700, 704), (1712, 806), (1418, 806)], '#b9c2cc', 6)
    art.oval((1552, 742, 1578, 768), '#ffffff', 3)
    art.card((1300, 766, 1390, 806), '#f7e07e', 4, 5)
    art.save('office-desk.png')


def thermometer():
    art = Art(720, 500)
    art.draw('rounded_rectangle', (190, 200, 560, 262), '#ffffff', radius=31 * SCALE, outline=INK, width=7 * SCALE)
    art.oval((120, 178, 226, 284), '#ef5a4f', 7)
    art.box((200, 218, 430, 244), '#ef5a4f', 12)
    for x in range(260, 540, 28):
        art.line([(x, 202), (x, 214 if x % 56 else 222)], INK, 3)
    art.card((430, 300, 610, 380), '#fff3c4', 14, 6)
    art.text((452, 304), '38.5℃', 44, '#d6423a')
    for x0 in (150, 196):
        art.arc((x0 - 40, 70, x0 + 10, 160), 200, 340, '#ef8a5a', 7)
    art.save('thermometer.png')


def animal_preview():
    sheet = Art(1280, 525)
    sheet.box((0, 0, 1279, 524), '#fbf1c7')
    for index, (name, label, color) in enumerate([
        ('mei', 'メイ', '#d9ecf7'), ('mei', 'メイ smile', '#d9ecf7'),
        ('tanu', 'タヌ', '#e9dccd'), ('tanu', 'タヌ surprised', '#e9dccd'),
    ]):
        face = label.split(' ')[1] if ' ' in label else 'neutral'
        x = 22 + index * 317
        sheet.box((x, 22, x + 285, 503), color, 22)
        with Image.open(ROOT / f'{name}-body.png') as body:
            portrait = body.copy()
        for layer in (face, 'open' if face != 'neutral' else 'closed'):
            with Image.open(ROOT / f'{name}-{layer}.png') as image:
                portrait.alpha_composite(image)
        portrait.thumbnail((266 * SCALE, 392 * SCALE), Image.Resampling.LANCZOS)
        sheet.image.alpha_composite(portrait, ((x + 142) * SCALE - portrait.width // 2, 31 * SCALE))
        sheet.text((x + 36, 430), label, 28, '#213b36')
    sheet.save('animal-preview.png')


def character_preview():
    sheet = Art(1280, 525)
    sheet.box((0, 0, 1279, 524), '#eae4d6')
    for index, (name, label, color) in enumerate([
        ('mika', '美香', '#d5e3ce'), ('ren', '蓮', '#dae4ee'),
        ('aoi', '葵', '#efdbca'), ('haru', '陽', '#d1e4e0'),
    ]):
        x = 22 + index * 317
        sheet.box((x, 22, x + 285, 503), color, 22)
        with Image.open(ROOT / f'{name}-body.png') as body:
            portrait = body.copy()
        for layer in ('neutral', 'closed'):
            with Image.open(ROOT / f'{name}-{layer}.png') as image:
                portrait.alpha_composite(image)
        portrait.thumbnail((266 * SCALE, 392 * SCALE), Image.Resampling.LANCZOS)
        sheet.image.alpha_composite(portrait, ((x + 142) * SCALE - portrait.width // 2, 31 * SCALE))
        sheet.text((x + 36, 420), label, 32, '#213b36')
        sheet.text((x + 36, 460), name, 20, '#34534b')
    sheet.save('character-preview.png')


def animals():
    animal('mei')
    animal('tanu')
    thermometer()
    animal_preview()
    office()


if __name__ == '__main__':
    if sys.argv[1:] == ['animals']:
        animals()
        sys.exit()
    store()
    character('mika', True)
    character('ren', False)
    character('aoi', True)
    character('haru', False)
    character_preview()
    bag()
    reception()
    teaching_props()
    animals()
