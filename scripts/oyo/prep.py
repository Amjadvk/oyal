import sys, os
from PIL import Image
src, dst = sys.argv[1], sys.argv[2]
maxpx = int(sys.argv[3]) if len(sys.argv) > 3 else 640
im = Image.open(src).convert('RGBA')
bbox = im.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()
if bbox: im = im.crop(bbox)
w, h = im.size; pad = int(max(w, h) * 0.04)
c = Image.new('RGBA', (w + 2*pad, h + 2*pad), (0,0,0,0)); c.paste(im, (pad, pad))
c.thumbnail((maxpx, maxpx), Image.LANCZOS)
c.save(dst, 'WEBP', quality=86, method=6)
print(os.path.basename(dst), c.size, os.path.getsize(dst)//1024, 'KB')
