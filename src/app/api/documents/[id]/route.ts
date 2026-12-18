import fs from 'fs';
import { NextRequest, NextResponse } from 'next/server';
import { ingestTextbookDocument } from '@/lib/ingestion';
import { readDb, writeDb } from '@/lib/store';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = readDb();
  const doc = db.documents.find((d) => d.id === id);
  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }
  const chapters = db.chapters.filter((c) => c.documentId === id);
  const pages = db.pages.filter((p) => p.documentId === id);
  return NextResponse.json({ document: doc, chapters, pages });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const body = await req.json();
  const db = readDb();
  const doc = db.documents.find((d) => d.id === id);
  if (!doc) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  if (typeof body.title === 'string' && body.title.trim()) doc.title = body.title.trim();
  if (typeof body.author === 'string') doc.author = body.author.trim();
  if (typeof body.edition === 'string') doc.edition = body.edition.trim();
  if (typeof body.subject === 'string') doc.subject = body.subject.trim();
  if (Array.isArray(body.tags)) doc.tags = body.tags;
  doc.updatedAt = new Date().toISOString();

  writeDb(db);
  return NextResponse.json({ document: doc });
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = readDb();
  const idx = db.documents.findIndex((d) => d.id === id);
  if (idx === -1) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  }

  const [removed] = db.documents.splice(idx, 1);
  db.pages = db.pages.filter((p) => p.documentId !== id);
  db.chapters = db.chapters.filter((c) => c.documentId !== id);
  db.chunks = db.chunks.filter((c) => c.documentId !== id);
  if (db.preferredBookId === id) {
    db.preferredBookId = db.documents[0]?.id;
  }
  writeDb(db);

  if (removed.storagePath && fs.existsSync(removed.storagePath)) {
    try {
      fs.unlinkSync(removed.storagePath);
    } catch {
      // Ignore cleanup error
    }
  }

  return NextResponse.json({ deleted: true, id });
}

export async function POST(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = readDb();
  const existing = db.documents.find((d) => d.id === id);
  if (!existing || !existing.storagePath || !fs.existsSync(existing.storagePath)) {
    return NextResponse.json(
      { error: 'Original file not available for reprocessing' },
      { status: 404 }
    );
  }

  const buffer = fs.readFileSync(existing.storagePath);
  // Remove old derived records
  db.documents = db.documents.filter((d) => d.id !== id);
  db.pages = db.pages.filter((p) => p.documentId !== id);
  db.chapters = db.chapters.filter((c) => c.documentId !== id);
  db.chunks = db.chunks.filter((c) => c.documentId !== id);
  writeDb(db);

  const reprocessed = await ingestTextbookDocument({
    fileName: existing.fileName,
    buffer,
    title: existing.title,
    author: existing.author,
    edition: existing.edition,
    subject: existing.subject,
    tags: existing.tags,
  });

  return NextResponse.json({ document: reprocessed });
}
