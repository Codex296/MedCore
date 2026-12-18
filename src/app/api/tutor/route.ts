import { NextRequest, NextResponse } from 'next/server';
import { askTextbookTutor } from '@/lib/rag';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const question = body.question?.toString().trim();
    if (!question) {
      return NextResponse.json({ error: 'Question is required' }, { status: 400 });
    }

    const response = await askTextbookTutor(question, {
      documentId: body.documentId || undefined,
      includeGeneralKnowledge: Boolean(body.includeGeneralKnowledge),
    });

    return NextResponse.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tutor error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
