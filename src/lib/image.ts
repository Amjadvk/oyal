/** Downscale a captured photo for AI analysis plus a tiny thumbnail for the log. */
export async function processPhoto(file: File) {
  const bitmap = await loadBitmap(file);
  const full = drawTo(bitmap, 1024, 0.82);
  const thumb = drawTo(bitmap, 220, 0.7, true);
  if ('close' in bitmap) (bitmap as ImageBitmap).close();
  return { full, thumb };
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    } catch {
      /* fall through */
    }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function drawTo(src: ImageBitmap | HTMLImageElement, max: number, q: number, square = false) {
  const w = 'naturalWidth' in src ? src.naturalWidth : src.width;
  const h = 'naturalHeight' in src ? src.naturalHeight : src.height;
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d')!;
  if (square) {
    const s = Math.min(w, h);
    canvas.width = canvas.height = max;
    c.drawImage(src, (w - s) / 2, (h - s) / 2, s, s, 0, 0, max, max);
  } else {
    const scale = Math.min(1, max / Math.max(w, h));
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    c.drawImage(src, 0, 0, canvas.width, canvas.height);
  }
  return canvas.toDataURL('image/jpeg', q);
}
