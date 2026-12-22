// Shrinks any picture to fit under maxBytes (default 200 KB) in the browser. Returns { base64, mime, blob }.
export async function compressImage(file, maxBytes = 200 * 1024, { maxSide = 1000, mime = 'image/jpeg' } = {}) {
  const bmp = await createImageBitmap(file);
  let side = Math.min(maxSide, Math.max(bmp.width, bmp.height));
  let quality = 0.9;
  for (let i = 0; i < 12; i++) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const ctx = c.getContext('2d');
    if (mime === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, mime, quality));
    if (blob && blob.size <= maxBytes) {
      const base64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
      return { base64, mime, blob };
    }
    if (quality > 0.5) quality -= 0.15; else side = Math.round(side * 0.8);
  }
  throw new Error('could not shrink the picture');
}
