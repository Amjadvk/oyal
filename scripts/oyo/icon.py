"""Turn a square icon render into the PWA icon set. usage: icon.py src.png"""
import os, sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
w, h = im.size; s = min(w, h)
im = im.crop(((w - s) // 2, (h - s) // 2, (w + s) // 2, (h + s) // 2))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public') + '/'
for name, px in [('icon-512.png', 512), ('icon-192.png', 192), ('apple-touch-icon.png', 180), ('favicon.png', 64)]:
    im.resize((px, px), Image.LANCZOS).save(out + name, optimize=True)
im.resize((256, 256), Image.LANCZOS).save(sys.argv[1].replace('.png', '_check.png'))
print('ok', im.size)
