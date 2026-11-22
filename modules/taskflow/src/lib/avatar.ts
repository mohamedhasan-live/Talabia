/**
 * تحويل صورة إلى صورة شخصية مصغّرة (JPEG 256×256) بصيغة data URL،
 * مع ضغط تدريجي حتى لا يتجاوز الحد المسموح في قاعدة البيانات.
 */

const AVATAR_SIZE = 256;
const MAX_BYTES = 400_000;
const MAX_INPUT_BYTES = 15 * 1024 * 1024;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذّر قراءة الصورة. جرّب صورة أخرى.'));
    };
    image.src = url;
  });
}

export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('اختر ملف صورة (JPG أو PNG أو WebP).');
  if (file.size > MAX_INPUT_BYTES) throw new Error('حجم الصورة كبير. اختر صورة أقل من 15 ميجابايت.');

  const image = await loadImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = AVATAR_SIZE;
  canvas.height = AVATAR_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('تعذّر تجهيز الصورة على هذا المتصفح.');

  // قصّ مربّع من منتصف الصورة (object-fit: cover).
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const sourceX = (image.naturalWidth - side) / 2;
  const sourceY = (image.naturalHeight - side) / 2;
  context.drawImage(image, sourceX, sourceY, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

  let quality = 0.9;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > MAX_BYTES && quality > 0.4) {
    quality -= 0.1;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > MAX_BYTES) {
    throw new Error('تعذّر ضغط الصورة بما يكفي. اختر صورة أبسط.');
  }
  return dataUrl;
}
