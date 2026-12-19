import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { searchTextbookChunks, toCitations } from '@/lib/prisma-rag';

export async function GET() {
  const user = await getOrCreateCurrentUser();
  const [mcqs, flashcards, masteries, weakTopics] = await Promise.all([
    prisma.mCQ.findMany({
      include: { options: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.flashcard.findMany({
      include: { reviews: { where: { userId: user.id } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.topicMastery.findMany({ where: { userId: user.id } }),
    prisma.weakTopic.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ]);

  return NextResponse.json({ mcqs, flashcards, masteries, weakTopics });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const body = await req.json();
    const action = body.action;

    if (action === 'generate_mcqs') {
      const topic = String(body.topic || 'Pharmacology').trim();
      const count = Math.min(25, Math.max(1, Number(body.count) || 5));
      const chunks = await searchTextbookChunks(user.id, topic, { limit: 8, minScore: 0.05 });
      if (chunks.length === 0) {
        return NextResponse.json(
          { error: 'No textbook content found. Upload a textbook first.' },
          { status: 400 }
        );
      }

      const created = [];
      for (let i = 0; i < count; i++) {
        const c = chunks[i % chunks.length];
        const drug = c.entities.drugNames[0] || 'Atropine';
        const cap = drug.charAt(0).toUpperCase() + drug.slice(1);
        const moa = c.entities.mechanisms[0] || c.content.slice(0, 140);
        const ae = c.entities.adverseEffects[0];

        const qText =
          ae && i % 2 === 1
            ? `According to ${c.bookTitle} (${c.chapter}, p. ${c.pageNumber}), which adverse effect is associated with ${cap}?`
            : `Based on ${c.bookTitle} (${c.chapter}, p. ${c.pageNumber}), what is the primary mechanism of ${cap}?`;

        const correctText = ae && i % 2 === 1 ? ae.slice(0, 120) : moa.slice(0, 120);
        const opts = [
          { label: 'A', text: correctText, isCorrect: true },
          { label: 'B', text: 'Irreversible inhibition of DNA polymerase', isCorrect: false },
          { label: 'C', text: 'Pure osmotic diuresis in proximal tubule', isCorrect: false },
          { label: 'D', text: 'Direct blockade of bacterial 50S ribosome', isCorrect: false },
        ];

        const mcq = await prisma.mCQ.create({
          data: {
            textbookId: c.textbookId,
            topic: topic || c.chapter,
            chapter: c.chapter,
            question: qText,
            explanation: `Verified in ${c.bookTitle} (${c.chapter}, p. ${c.pageNumber}): ${correctText}`,
            citationsJson: JSON.stringify(toCitations([c])),
            options: { create: opts },
          },
          include: { options: true },
        });
        created.push(mcq);
      }

      return NextResponse.json({ mcqs: created });
    }

    if (action === 'submit_mcq') {
      const { mcqId, selectedLabel } = body;
      const mcq = await prisma.mCQ.findUnique({
        where: { id: mcqId },
        include: { options: true },
      });
      if (!mcq) return NextResponse.json({ error: 'MCQ not found' }, { status: 404 });

      const chosen = mcq.options.find((o) => o.label === selectedLabel);
      const isCorrect = Boolean(chosen?.isCorrect);

      await prisma.mCQAttempt.create({
        data: { userId: user.id, mcqId, selectedOption: String(selectedLabel), isCorrect },
      });

      const existing = await prisma.topicMastery.findUnique({
        where: { userId_topic: { userId: user.id, topic: mcq.topic } },
      });
      const attempts = (existing?.attempts || 0) + 1;
      const correct = (existing?.correct || 0) + (isCorrect ? 1 : 0);
      await prisma.topicMastery.upsert({
        where: { userId_topic: { userId: user.id, topic: mcq.topic } },
        update: { attempts, correct, accuracy: Math.round((correct / attempts) * 100) },
        create: {
          userId: user.id,
          topic: mcq.topic,
          attempts,
          correct,
          accuracy: Math.round((correct / attempts) * 100),
        },
      });

      if (!isCorrect) {
        await prisma.weakTopic.create({
          data: { userId: user.id, topic: mcq.topic, missedConcept: mcq.question.slice(0, 100) },
        });
      }

      return NextResponse.json({
        isCorrect,
        correctLabel: mcq.options.find((o) => o.isCorrect)?.label,
        explanation: mcq.explanation,
      });
    }

    if (action === 'generate_flashcards') {
      const topic = String(body.topic || 'Pharmacology').trim();
      const chunks = await searchTextbookChunks(user.id, topic, { limit: 6, minScore: 0.05 });
      if (chunks.length === 0) {
        return NextResponse.json({ error: 'No textbook content found.' }, { status: 400 });
      }

      const created = [];
      for (const c of chunks.slice(0, 6)) {
        const drug = c.entities.drugNames[0] || c.section;
        const moa = c.entities.mechanisms[0] || c.content.slice(0, 180);
        const fc = await prisma.flashcard.create({
          data: {
            textbookId: c.textbookId,
            topic: topic || c.chapter,
            front: `What is the key pharmacology / mechanism of ${drug}?`,
            back: moa,
            citationsJson: JSON.stringify(toCitations([c])),
          },
        });
        created.push(fc);
      }

      return NextResponse.json({ flashcards: created });
    }

    if (action === 'review_flashcard') {
      const { flashcardId, quality } = body;
      const q = Number(quality) >= 3 ? 4 : 1;
      const existing = await prisma.flashcardReview.findUnique({
        where: { userId_flashcardId: { userId: user.id, flashcardId } },
      });

      let reps = existing?.repetitions || 0;
      let interval = existing?.intervalDays || 1;
      let ease = existing?.easeFactor || 2.5;

      if (q < 3) {
        reps = 0;
        interval = 1;
      } else {
        interval = reps === 0 ? 1 : reps === 1 ? 6 : Math.round(interval * ease);
        reps += 1;
      }
      ease = Math.max(1.3, Number((ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))).toFixed(2)));
      const nextReviewAt = new Date();
      nextReviewAt.setDate(nextReviewAt.getDate() + interval);

      const review = await prisma.flashcardReview.upsert({
        where: { userId_flashcardId: { userId: user.id, flashcardId } },
        update: { easeFactor: ease, intervalDays: interval, repetitions: reps, quality: q, nextReviewAt },
        create: {
          userId: user.id,
          flashcardId,
          easeFactor: ease,
          intervalDays: interval,
          repetitions: reps,
          quality: q,
          nextReviewAt,
        },
      });
      return NextResponse.json({ review });
    }

    return NextResponse.json({ error: 'Unknown study action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Study API error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
