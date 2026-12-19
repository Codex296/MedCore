import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { appendLocalChunk } from '@/lib/object-storage';
import { prisma } from '@/lib/prisma';

export async function PUT(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const { searchParams } = new URL(req.url);
    const fileId = searchParams.get('fileId');
    const offset = Number(req.headers.get('x-offset') || '0');

    if (!fileId) {
      return NextResponse.json({ error: 'fileId is required' }, { status: 400 });
    }

    const fileRecord = await prisma.textbookFile.findUnique({
      where: { id: fileId },
      include: { textbook: true },
    });
    if (!fileRecord || fileRecord.textbook.userId !== user.id) {
      return NextResponse.json({ error: 'Upload file not found' }, { status: 404 });
    }

    const arrayBuffer = await req.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    appendLocalChunk(fileRecord.storageKey, buffer, offset);

    return NextResponse.json({ ok: true, bytesWritten: buffer.length, nextOffset: offset + buffer.length });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Chunk upload failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
