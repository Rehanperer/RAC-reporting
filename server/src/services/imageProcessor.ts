import sharp from 'sharp';
import heicConvert from 'heic-convert';

export interface ProcessedImageResult {
  dataUrl: string;
  mimeType: string;
  naturalWidth: number;
  naturalHeight: number;
  fileName: string;
}

/**
 * Processes an uploaded image (JPG, PNG, WEBP, HEIC/HEIF):
 * - Converts HEIC/HEIF to JPEG buffer
 * - Applies EXIF orientation automatically (.rotate())
 * - Resizes very large photos down to <= 1800px on the longest edge while preserving aspect ratio
 * - Compresses cleanly for fast preview & lean DOCX export
 */
export async function processUploadedImage(
  inputBuffer: Buffer,
  fileName: string,
  mimeType: string,
  opts: { preserveTransparency?: boolean; maxDimension?: number } = {}
): Promise<ProcessedImageResult> {
  const lowerName = fileName.toLowerCase();
  const isHeic =
    lowerName.endsWith('.heic') ||
    lowerName.endsWith('.heif') ||
    mimeType.toLowerCase().includes('heic') ||
    mimeType.toLowerCase().includes('heif');

  let workBuffer = inputBuffer;
  if (isHeic) {
    const converted = await heicConvert({
      buffer: inputBuffer,
      format: 'JPEG',
      quality: 0.9,
    });
    workBuffer = Buffer.from(converted);
  }

  const maxDim = opts.maxDimension ?? 1800;
  let pipeline = sharp(workBuffer).rotate(); // respects EXIF orientation automatically
  const meta = await pipeline.metadata();

  const shouldResize = (meta.width && meta.width > maxDim) || (meta.height && meta.height > maxDim);
  if (shouldResize) {
    pipeline = pipeline.resize({
      width: maxDim,
      height: maxDim,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const keepPng = opts.preserveTransparency || (mimeType.includes('png') && meta.hasAlpha);
  let outBuf: Buffer;
  let outMime: string;
  let outExt: string;

  if (keepPng) {
    outBuf = await pipeline.png({ compressionLevel: 8 }).toBuffer();
    outMime = 'image/png';
    outExt = 'png';
  } else {
    outBuf = await pipeline.jpeg({ quality: 84, mozjpeg: true }).toBuffer();
    outMime = 'image/jpeg';
    outExt = 'jpg';
  }

  const finalMeta = await sharp(outBuf).metadata();
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'photo';

  return {
    dataUrl: `data:${outMime};base64,${outBuf.toString('base64')}`,
    mimeType: outMime,
    naturalWidth: finalMeta.width ?? 1200,
    naturalHeight: finalMeta.height ?? 900,
    fileName: `${baseName}.${outExt}`,
  };
}
