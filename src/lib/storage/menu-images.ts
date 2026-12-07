import fs from 'fs';
import path from 'path';
import { sanitizeFilename } from '@/lib/security/input-sanitizer';
import { validateAvatarFile, validateImageMagicBytes } from './avatars';
import { uploadBlob, downloadBlob } from './azure-blob';

const LOCAL_MENU_DIR = path.join(process.cwd(), 'public', 'uploads', 'menu');

function ensureLocalMenuDir(): void {
  if (!fs.existsSync(LOCAL_MENU_DIR)) {
    fs.mkdirSync(LOCAL_MENU_DIR, { recursive: true });
  }
}

export async function saveMenuImageBuffer(
  buffer: Buffer,
  mimeType: string,
  originalFilename?: string
): Promise<{ url: string; filename: string }> {
  const validation = validateAvatarFile(mimeType, buffer.length, originalFilename);
  if (!validation.valid || !validation.ext) {
    throw new Error(validation.error || 'Invalid menu image file');
  }

  if (!validateImageMagicBytes(buffer)) {
    throw new Error('Image content does not match JPG, PNG, or WEBP signature.');
  }

  const cleanBase = sanitizeFilename(originalFilename || 'dish')
    .replace(path.extname(originalFilename || ''), '')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 32);
  const uniqueFilename = `dish-${cleanBase || 'item'}-${Date.now()}${validation.ext}`;
  const blobPath = `menu/${uniqueFilename}`;

  try {
    await uploadBlob({
      blobPath,
      buffer,
      mimeType,
      metadata: { uploadedAt: new Date().toISOString() },
    });
    return { url: `/api/uploads/menu/${uniqueFilename}`, filename: uniqueFilename };
  } catch {
    ensureLocalMenuDir();
    fs.writeFileSync(path.join(LOCAL_MENU_DIR, uniqueFilename), buffer);
    return { url: `/api/uploads/menu/${uniqueFilename}`, filename: uniqueFilename };
  }
}

export async function readMenuImageBuffer(
  filename: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  const safeName = path.basename(filename);
  const ext = path.extname(safeName).toLowerCase();
  const mimeType =
    ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/png';

  const localPath = path.join(LOCAL_MENU_DIR, safeName);
  if (fs.existsSync(localPath)) {
    return { buffer: fs.readFileSync(localPath), mimeType };
  }

  try {
    const result = await downloadBlob({ blobPath: `menu/${safeName}` });
    if (result?.buffer) return { buffer: result.buffer, mimeType: result.mimeType || mimeType };
  } catch {
    // Fallback null
  }

  return null;
}
