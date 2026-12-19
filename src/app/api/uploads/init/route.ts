import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { getOrCreateCurrentUser } from '@/lib/auth';
import {
  createPresignedUploadUrl,
  getMaxUploadBytes,
  isS3Configured,
} from '@/lib/object-storage';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const body = await req.json();

    const fileName = String(body.fileName || '').trim();
    const fileSizeBytes = Number(body.fileSizeBytes || 0);
    const title = String(body.title || fileName.replace(/\.(pdf|docx|txt)$/i, '')).trim();
    const author = body.author ? String(body.author).trim() : null;
    const edition = body.edition ? String(body.edition).trim() : null;
    const subject = String(body.subject || 'Pharmacology').trim();

    const extMatch = fileName.toLowerCase().match(/\.(pdf|docx|txt)$/);
    if (!extMatch) {
      return NextResponse.json(
        { error: 'Unsupported file format. Upload PDF, DOCX, or TXT.' },
        { status: 400 }
      );
    }
    const fileType = extMatch[1];

    const maxBytes = getMaxUploadBytes();
    if (!fileSizeBytes || fileSizeBytes <= 0) {
      return NextResponse.json({ error: 'File size must be greater than 0 bytes.' }, { status: 400 });
    }
    if (fileSizeBytes > maxBytes) {
      return NextResponse.json(
        { error: `File exceeds configured limit (${Math.round(maxBytes / (1024 * 1024))} MB).` },
        { status: 400 }
      );
    }

    const storageKey = `users/${user.id}/${uuidv4()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const contentType =
      fileType === 'pdf'
        ? 'application/pdf'
        : fileType === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'text/plain';

    const presignedUrl = await createPresignedUploadUrl(storageKey, contentType);
    const storageType = presignedUrl ? 's3' : 'local';

    const textbook = await prisma.textbook.create({
      data: {
        userId: user.id,
        title,
        author,
        edition,
        subject,
        processingStatus: 'uploading',
        files: {
          create: {
            fileName,
            fileType,
            fileSizeBytes,
            storageKey,
            storageType,
            uploadStatus: 'pending',
          },
        },
        jobs: {
          create: {
            status: 'queued',
            progressPct: 0,
            currentStage: 'Awaiting direct upload',
          },
        },
      },
      include: { files: true, jobs: true },
    });

    return NextResponse.json({
      textbookId: textbook.id,
      fileId: textbook.files[0].id,
      jobId: textbook.jobs[0].id,
      storageType,
      uploadMode: isS3Configured() && presignedUrl ? 's3_presigned' : 'chunked_local',
      presignedUrl,
      chunkEndpoint: `/api/uploads/chunk?fileId=${textbook.files[0].id}`,
      chunkSizeBytes: 2 * 1024 * 1024, // 2 MB chunks for >50MB files
      maxUploadMb: Math.round(maxBytes / (1024 * 1024)),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to initialize upload';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
