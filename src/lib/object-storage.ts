import fs from 'fs';
import path from 'path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const LOCAL_STORAGE_ROOT = path.join(process.cwd(), '.medcore-storage');

export function getMaxUploadBytes(): number {
  const mb = Number(process.env.MAX_TEXTBOOK_UPLOAD_MB || '500');
  return Math.max(51, mb) * 1024 * 1024;
}

export function isS3Configured(): boolean {
  return Boolean(
    process.env.S3_BUCKET &&
      process.env.S3_ACCESS_KEY_ID &&
      process.env.S3_SECRET_ACCESS_KEY
  );
}

function getS3Client(): S3Client {
  return new S3Client({
    region: process.env.S3_REGION || 'auto',
    endpoint: process.env.S3_ENDPOINT || undefined,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID!,
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY!,
    },
  });
}

export async function createPresignedUploadUrl(
  storageKey: string,
  contentType: string
): Promise<string | null> {
  if (!isS3Configured()) return null;
  const client = getS3Client();
  const command = new PutObjectCommand({
    Bucket: process.env.S3_BUCKET!,
    Key: storageKey,
    ContentType: contentType,
  });
  return getSignedUrl(client, command, { expiresIn: 3600 });
}

export function getLocalObjectPath(storageKey: string): string {
  const safeKey = storageKey.replace(/\.\./g, '').replace(/^\/+/, '');
  const full = path.join(LOCAL_STORAGE_ROOT, safeKey);
  const dir = path.dirname(full);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return full;
}

export function appendLocalChunk(storageKey: string, chunkBuffer: Buffer, offset: number): void {
  const fullPath = getLocalObjectPath(storageKey);
  const fd = fs.openSync(fullPath, offset === 0 ? 'w' : 'r+');
  try {
    fs.writeSync(fd, chunkBuffer, 0, chunkBuffer.length, offset);
  } finally {
    fs.closeSync(fd);
  }
}

export async function readObjectBuffer(storageKey: string, storageType: string): Promise<Buffer> {
  if (storageType === 's3' && isS3Configured()) {
    const client = getS3Client();
    const res = await client.send(
      new GetObjectCommand({
        Bucket: process.env.S3_BUCKET!,
        Key: storageKey,
      })
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error('Empty S3 object');
    return Buffer.from(bytes);
  }

  const fullPath = getLocalObjectPath(storageKey);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Stored textbook file not found on disk');
  }
  return fs.readFileSync(fullPath);
}

export async function deleteStoredObject(storageKey: string, storageType: string): Promise<void> {
  if (storageType === 's3' && isS3Configured()) {
    try {
      const client = getS3Client();
      await client.send(
        new DeleteObjectCommand({
          Bucket: process.env.S3_BUCKET!,
          Key: storageKey,
        })
      );
    } catch {
      // Ignore S3 deletion errors
    }
    return;
  }

  const fullPath = getLocalObjectPath(storageKey);
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // Ignore local file deletion errors
    }
  }
}
