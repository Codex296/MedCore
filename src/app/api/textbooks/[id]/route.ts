import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { deleteStoredObject } from '@/lib/object-storage';
import { prisma } from '@/lib/prisma';
import { processTextbookJob } from '@/lib/textbook-worker';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getOrCreateCurrentUser();
  const { id } = await context.params;
  const body = await req.json();

  const existing = await prisma.textbook.findUnique({ where: { id } });
  if (!existing || existing.userId !== user.id) {
    return NextResponse.json({ error: 'Textbook not found' }, { status: 404 });
  }

  const updated = await prisma.textbook.update({
    where: { id },
    data: {
      ...(typeof body.title === 'string' && body.title.trim() ? { title: body.title.trim() } : {}),
      ...(typeof body.author === 'string' ? { author: body.author.trim() } : {}),
      ...(typeof body.edition === 'string' ? { edition: body.edition.trim() } : {}),
    },
  });

  return NextResponse.json({ textbook: updated });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getOrCreateCurrentUser();
  const { id } = await context.params;

  const existing = await prisma.textbook.findUnique({
    where: { id },
    include: { files: true },
  });
  if (!existing || existing.userId !== user.id) {
    return NextResponse.json({ error: 'Textbook not found' }, { status: 404 });
  }

  for (const f of existing.files) {
    await deleteStoredObject(f.storageKey, f.storageType);
  }

  await prisma.textbook.delete({ where: { id } });
  return NextResponse.json({ deleted: true, id });
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getOrCreateCurrentUser();
  const { id } = await context.params;

  const existing = await prisma.textbook.findUnique({
    where: { id },
    include: { jobs: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  if (!existing || existing.userId !== user.id) {
    return NextResponse.json({ error: 'Textbook not found' }, { status: 404 });
  }

  const job = existing.jobs[0]
    ? existing.jobs[0]
    : await prisma.textbookProcessingJob.create({
        data: { textbookId: id, status: 'queued', currentStage: 'Retrying processing' },
      });

  setImmediate(() => {
    processTextbookJob(job.id).catch(() => {});
  });

  return NextResponse.json({ ok: true, jobId: job.id });
}
