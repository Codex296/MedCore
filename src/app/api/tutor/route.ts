import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { askTextbookTutorPrisma } from '@/lib/prisma-rag';

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const body = await req.json();
    const question = body.question?.toString().trim();
    if (!question) {
      return NextResponse.json({ error: 'Question is required' }, { status: 400 });
    }

    const response = await askTextbookTutorPrisma(user.id, question, {
      textbookId: body.textbookId || undefined,
      includeGeneralKnowledge: Boolean(body.includeGeneralKnowledge),
    });

    return NextResponse.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tutor error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
