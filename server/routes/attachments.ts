import crypto from 'node:crypto';
import path from 'node:path';
import express, { Router, type Response } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { store } from '../store.ts';
import type { AttachmentKind } from '../types.ts';

export const attachmentsRouter = Router();

export const MAX_ATTACHMENTS_PER_MESSAGE = 8;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_BYTES = 45 * 1024 * 1024; // 45 MB

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const TEXT_MIMES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/html',
  'text/css',
  'text/javascript',
  'application/json',
  'application/xml',
  'text/xml',
  'application/x-yaml',
  'text/yaml',
]);
const TEXT_EXTENSIONS = new Set([
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.py',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.html',
  '.css',
  '.sql',
  '.yaml',
  '.yml',
  '.xml',
  '.log',
  '.kt',
  '.java',
  '.rs',
  '.go',
  '.cpp',
  '.c',
  '.h',
  '.sh',
]);

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov']);

interface PendingChunkUpload {
  id: string;
  userId: string;
  isGuest: boolean;
  name: string;
  mimeType: string;
  expectedSize: number;
  chunks: Map<number, Buffer>;
  totalChunks: number;
  createdAt: number;
}

const chunkUploads = new Map<string, PendingChunkUpload>();

function matchesMagicBytes(buf: Buffer, mimeType: string, ext: string): boolean {
  if (buf.length < 4) {
    return TEXT_MIMES.has(mimeType) || TEXT_EXTENSIONS.has(ext);
  }
  // Block executable binaries outright
  if (buf[0] === 0x4d && buf[1] === 0x5a) return false; // PE / MZ
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return false; // ELF
  if (
    (buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
    (buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && buf[3] === 0xcf)
  ) {
    return false; // Mach-O
  }

  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/gif') {
    const head = buf.subarray(0, 4).toString('ascii');
    return head === 'GIF8';
  }
  if (mimeType === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 5).toString('ascii') === '%PDF-';
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  if (mimeType === 'video/webm') {
    return buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  }
  // For text / code files ensure there are no null bytes
  if (TEXT_MIMES.has(mimeType) || TEXT_EXTENSIONS.has(ext)) {
    const sample = buf.subarray(0, Math.min(buf.length, 4096));
    return !sample.includes(0x00);
  }
  return false;
}

export function validateAttachmentBuffer(input: {
  name: string;
  mimeType: string;
  buffer: Buffer;
}):
  | { ok: true; kind: AttachmentKind; cleanName: string; mimeType: string; contentText?: string }
  | { ok: false; message: string } {
  const cleanName = path.basename(input.name || 'attachment').replace(/[\r\n\0]/g, '');
  const ext = path.extname(cleanName).toLowerCase();
  const mime = (input.mimeType || 'application/octet-stream').toLowerCase().split(';')[0].trim();

  let kind: AttachmentKind;
  if (IMAGE_MIMES.has(mime) && IMAGE_EXTENSIONS.has(ext)) {
    kind = 'image';
    if (input.buffer.byteLength > MAX_IMAGE_BYTES) {
      return { ok: false, message: `"${cleanName}" exceeds the 10 MB image upload limit.` };
    }
  } else if (VIDEO_MIMES.has(mime) && VIDEO_EXTENSIONS.has(ext)) {
    kind = 'video';
    if (input.buffer.byteLength > MAX_VIDEO_BYTES) {
      return { ok: false, message: `"${cleanName}" exceeds the 45 MB video upload limit.` };
    }
  } else if (mime === 'application/pdf' && ext === '.pdf') {
    kind = 'file';
    if (input.buffer.byteLength > MAX_FILE_BYTES) {
      return { ok: false, message: `"${cleanName}" exceeds the 5 MB PDF upload limit.` };
    }
  } else if (TEXT_EXTENSIONS.has(ext) && (TEXT_MIMES.has(mime) || mime === 'application/octet-stream' || mime === '')) {
    kind = 'file';
    if (input.buffer.byteLength > MAX_FILE_BYTES) {
      return { ok: false, message: `"${cleanName}" exceeds the 5 MB file upload limit.` };
    }
  } else {
    return {
      ok: false,
      message: `Unsupported file type for "${cleanName}". Supported formats: PNG, JPEG, WebP, GIF, MP4, WebM, MOV, PDF, and code/text documents.`,
    };
  }

  if (input.buffer.byteLength === 0) {
    return { ok: false, message: `"${cleanName}" is empty.` };
  }

  if (!matchesMagicBytes(input.buffer, mime, ext)) {
    return {
      ok: false,
      message: `"${cleanName}" failed file signature verification. Its content does not match the declared file type.`,
    };
  }

  let contentText: string | undefined;
  if (kind === 'file' && mime !== 'application/pdf') {
    contentText = input.buffer.toString('utf8').slice(0, 60_000);
  }

  const normalizedMime =
    mime === 'application/octet-stream' || !mime ? 'text/plain' : mime;

  return { ok: true, kind, cleanName, mimeType: normalizedMime, contentText };
}

// Single-shot raw binary upload with real progress support via XHR
attachmentsRouter.post(
  '/upload',
  requireAuth,
  express.raw({ type: '*/*', limit: '50mb' }),
  async (req: AuthenticatedRequest, res: Response) => {
    const rawName = String(req.headers['x-file-name'] || 'attachment');
    const filename = decodeURIComponent(rawName);
    const mimeType = String(req.headers['x-file-mime'] || req.headers['content-type'] || 'application/octet-stream');

    const buffer = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : '');

    const validated = validateAttachmentBuffer({ name: filename, mimeType, buffer });
    if (!validated.ok) {
      return res.status(400).json({ error: validated.message });
    }

    const saved = await store.saveAttachment({
      userId: req.user!.id,
      isGuest: req.user!.isGuest,
      name: validated.cleanName,
      mimeType: validated.mimeType,
      kind: validated.kind,
      buffer,
      contentText: validated.contentText,
    });

    res.status(201).json({
      attachment: {
        id: saved.id,
        name: saved.name,
        mimeType: saved.mimeType,
        kind: saved.kind,
        size: saved.size,
        previewUrl: `/api/attachments/${saved.id}/content`,
        ephemeral: saved.isGuest,
      },
    });
  }
);

// Chunked resumable upload endpoints for larger videos/files
attachmentsRouter.post('/chunked/init', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { name, mimeType, size, totalChunks } = req.body || {};
  if (typeof name !== 'string' || typeof size !== 'number' || typeof totalChunks !== 'number') {
    return res.status(400).json({ error: 'Invalid upload metadata.' });
  }
  if (size <= 0 || size > MAX_VIDEO_BYTES || totalChunks < 1 || totalChunks > 200) {
    return res.status(400).json({ error: 'File exceeds maximum supported upload size.' });
  }
  const uploadId = crypto.randomUUID();
  chunkUploads.set(uploadId, {
    id: uploadId,
    userId: req.user!.id,
    isGuest: req.user!.isGuest,
    name: path.basename(name),
    mimeType: String(mimeType || 'application/octet-stream'),
    expectedSize: size,
    chunks: new Map(),
    totalChunks,
    createdAt: Date.now(),
  });
  res.status(201).json({ uploadId });
});

attachmentsRouter.post(
  '/chunked/:uploadId/chunk',
  requireAuth,
  express.raw({ type: '*/*', limit: '6mb' }),
  (req: AuthenticatedRequest, res: Response) => {
    const upload = chunkUploads.get(String(req.params.uploadId));
    if (!upload || upload.userId !== req.user!.id) {
      return res.status(404).json({ error: 'Upload session not found.' });
    }
    const index = Number(req.headers['x-chunk-index']);
    if (!Number.isInteger(index) || index < 0 || index >= upload.totalChunks) {
      return res.status(400).json({ error: 'Invalid chunk index.' });
    }
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    upload.chunks.set(index, buf);
    res.json({ receivedChunks: upload.chunks.size, totalChunks: upload.totalChunks });
  }
);

attachmentsRouter.post('/chunked/:uploadId/complete', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const uploadId = String(req.params.uploadId);
  const upload = chunkUploads.get(uploadId);
  if (!upload || upload.userId !== req.user!.id) {
    return res.status(404).json({ error: 'Upload session not found.' });
  }
  if (upload.chunks.size !== upload.totalChunks) {
    return res.status(400).json({ error: 'Upload is incomplete. Missing chunks.' });
  }

  const ordered: Buffer[] = [];
  for (let i = 0; i < upload.totalChunks; i += 1) {
    const chunk = upload.chunks.get(i);
    if (!chunk) {
      return res.status(400).json({ error: `Missing chunk ${i}.` });
    }
    ordered.push(chunk);
  }
  chunkUploads.delete(uploadId);

  const combined = Buffer.concat(ordered);
  const validated = validateAttachmentBuffer({
    name: upload.name,
    mimeType: upload.mimeType,
    buffer: combined,
  });
  if (!validated.ok) {
    return res.status(400).json({ error: validated.message });
  }

  const saved = await store.saveAttachment({
    userId: req.user!.id,
    isGuest: req.user!.isGuest,
    name: validated.cleanName,
    mimeType: validated.mimeType,
    kind: validated.kind,
    buffer: combined,
    contentText: validated.contentText,
  });

  res.status(201).json({
    attachment: {
      id: saved.id,
      name: saved.name,
      mimeType: saved.mimeType,
      kind: saved.kind,
      size: saved.size,
      previewUrl: `/api/attachments/${saved.id}/content`,
      ephemeral: saved.isGuest,
    },
  });
});

// Owner-only attachment retrieval with HTTP Range support for video players
attachmentsRouter.get('/:id/content', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const rec = await store.getAttachment(req.user!.id, String(req.params.id));
  if (!rec || !rec.buffer) {
    return res.status(404).json({ error: 'Attachment not found.' });
  }

  const total = rec.buffer.byteLength;
  const range = req.headers.range;
  res.setHeader('Content-Type', rec.mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=3600');

  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (start < total && start <= end) {
        const chunk = rec.buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        return res.send(chunk);
      }
    }
  }

  res.setHeader('Content-Length', String(total));
  res.send(rec.buffer);
});

attachmentsRouter.delete('/:id', requireAuth, async (req: AuthenticatedRequest, res: Response) => {
  const deleted = await store.deleteAttachment(req.user!.id, String(req.params.id));
  if (!deleted) return res.status(404).json({ error: 'Attachment not found.' });
  res.json({ ok: true });
});
