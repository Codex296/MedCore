import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { processTextbookJob } from '@/lib/textbook-worker';

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const body = await req.json();
    const { textbookId, fileId, jobId } = body;

    const textbook = await prisma.textbook.findUnique({
      where: { id: textbookId },
      include: { files: true, jobs: true },
    });
    if (!textbook || textbook.userId !== user.id) {
      return NextResponse.json({ error: 'Textbook not found' }, { status: 404 });
    }

    await prisma.textbookFile.update({
      where: { id: fileId },
      data: { uploadStatus: 'completed' },
    });

    await prisma.textbook.update({
      where: { id: textbookId },
      data: { processingStatus: 'processing' },
    });

    const targetJobId = jobId || textbook.jobs[0]?.id;
    if (targetJobId) {
      // Trigger asynchronous background worker without blocking HTTP response
      setImmediate(() => {
        processTextbookJob(targetJobId).catch(() => {});
      });
    }

    return NextResponse.json({
      ok: true,
      textbookId,
      jobId: targetJobId,
      status: 'processing',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to finalize upload';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
