"""Regenerate the project's original PNG layers with Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import random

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


if __name__ == '__main__':
    store()
    character('mika', True)
    character('ren', False)
    character('aoi', True)
    character('haru', False)
    character_preview()
    bag()
    reception()
    teaching_props()
