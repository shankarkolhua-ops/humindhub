// Photos straight from a phone carry metadata: GPS position, capture time, device model and serial.
// Storage serves files byte-for-byte (avatars, covers and post images publicly), so that metadata
// would be published with the picture. Re-encoding the pixels through a canvas keeps only the
// picture. Browser-only; runs before every image upload (lib/supabase.js uploadMedia, chat).
//
// Not covered: GIF (re-encoding would drop animation; GIFs rarely carry location), videos (phones can
// embed GPS in MP4 metadata; stripping needs remuxing) and documents (PDF author fields).
const REENCODE = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_SIDE = 4096; // also bounds memory on very large camera images

export async function stripImageMetadata(file) {
  const type = String(file?.type || '').split(';')[0].trim().toLowerCase();
  if (!REENCODE.includes(type)) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); // keeps EXIF rotation in the pixels
  } catch {
    throw new Error('This image could not be read. Save it again as JPEG or PNG and retry.');
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); } // JPEG has no transparency
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.9));
  if (!blob) throw new Error('This image could not be processed. Try a smaller JPEG or PNG.');
  const outType = blob.type || 'image/png'; // a browser that cannot encode WebP returns PNG
  const name = outType === type ? file.name : file.name.replace(/\.[^.]*$/, '') + '.' + outType.split('/')[1];
  return new File([blob], name, { type: outType, lastModified: Date.now() });
}
