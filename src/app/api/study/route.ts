import { NextRequest, NextResponse } from 'next/server';
import {
  evaluateActiveRecall,
  generateFlashcardsFromTextbooks,
  generateMcqsFromTextbooks,
} from '@/lib/rag';
import { readDb, unlockAchievement, updateTopicPerformance, writeDb } from '@/lib/store';

export async function GET() {
  const db = readDb();
  return NextResponse.json({
    chapters: db.chapters,
    documents: db.documents,
    decks: db.decks,
    flashcards: db.flashcards,
    mcqs: db.mcqs,
    performance: db.performance,
    studyPlan: db.studyPlan,
    achievements: db.achievements,
    consultations: db.consultations,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'chapter_revision') {
      const db = readDb();
      const chapter = db.chapters.find((c) => c.id === body.chapterId);
      if (!chapter) {
        return NextResponse.json({ error: 'Chapter not found' }, { status: 404 });
      }
      const doc = db.documents.find((d) => d.id === chapter.documentId);
      const chunks = db.chunks.filter(
        (c) => c.documentId === chapter.documentId && c.chapter === chapter.chapterTitle
      );

      const revision = {
        chapterTitle: chapter.chapterTitle,
        bookTitle: doc?.title || 'Uploaded Textbook',
        edition: doc?.edition,
        pageRange: `pp. ${chapter.pageStart}–${chapter.pageEnd}`,
        summary: chunks
          .slice(0, 3)
          .map((c) => c.content.slice(0, 260))
          .join('\n\n'),
        highYieldConcepts: Array.from(new Set(chunks.flatMap((c) => c.entities.examPoints))).slice(0, 6),
        drugClassifications: chapter.keyDrugs,
        mechanisms: Array.from(new Set(chunks.flatMap((c) => c.entities.mechanisms))).slice(0, 6),
        indications: Array.from(new Set(chunks.flatMap((c) => c.entities.indications))).slice(0, 6),
        adverseEffects: Array.from(new Set(chunks.flatMap((c) => c.entities.adverseEffects))).slice(0, 6),
        contraindications: Array.from(new Set(chunks.flatMap((c) => c.entities.contraindications))).slice(0, 6),
        citations: chunks.slice(0, 4).map((c) => ({
          documentId: c.documentId,
          bookTitle: c.bookTitle,
          edition: c.edition,
          chapter: c.chapter,
          section: c.section,
          page: c.pageStart,
          pageEnd: c.pageEnd,
          supportingText: c.content.slice(0, 320),
          trustLevel: 'textbook_supported' as const,
        })),
      };
      return NextResponse.json({ revision });
    }

    if (action === 'generate_flashcards') {
      const cards = await generateFlashcardsFromTextbooks(
        body.topic || 'pharmacology',
        Number(body.count) || 6,
        body.documentId || undefined
      );
      return NextResponse.json({ flashcards: cards });
    }

    if (action === 'review_flashcard') {
      const db = readDb();
      const card = db.flashcards.find((f) => f.id === body.flashcardId);
      if (!card) {
        return NextResponse.json({ error: 'Flashcard not found' }, { status: 404 });
      }
      // SM-2 algorithm (quality: 1 = don't know, 4 = know it)
      const quality = Number(body.quality) >= 3 ? 4 : 1;
      if (quality < 3) {
        card.repetitions = 0;
        card.intervalDays = 1;
      } else {
        if (card.repetitions === 0) card.intervalDays = 1;
        else if (card.repetitions === 1) card.intervalDays = 6;
        else card.intervalDays = Math.round(card.intervalDays * card.easeFactor);
        card.repetitions += 1;
      }
      card.easeFactor = Math.max(
        1.3,
        Number((card.easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))).toFixed(2))
      );
      card.lastQuality = quality;
      const next = new Date();
      next.setDate(next.getDate() + card.intervalDays);
      card.nextReviewAt = next.toISOString();

      updateTopicPerformance(db, card.topic, quality >= 3, quality < 3 ? card.front : undefined);
      writeDb(db);
      return NextResponse.json({ flashcard: card });
    }

    if (action === 'generate_mcqs') {
      const mcqs = await generateMcqsFromTextbooks({
        topic: body.topic || undefined,
        documentId: body.documentId || undefined,
        chapter: body.chapter || undefined,
        count: Math.min(50, Math.max(1, Number(body.count) || 5)),
        questionType: body.questionType || undefined,
      });
      return NextResponse.json({ mcqs });
    }

    if (action === 'submit_mcq') {
      const db = readDb();
      const mcq = db.mcqs.find((m) => m.id === body.mcqId);
      if (!mcq) {
        return NextResponse.json({ error: 'MCQ not found' }, { status: 404 });
      }
      const isCorrect = String(body.selectedAnswer).toUpperCase() === mcq.correctAnswer.toUpperCase();
      updateTopicPerformance(db, mcq.topic, isCorrect, isCorrect ? undefined : mcq.question.slice(0, 80));
      if (isCorrect) {
        unlockAchievement(db, 'first_mcq', 'Pharmacology Scholar', 'Answered your first textbook-grounded MCQ correctly.');
      }
      writeDb(db);
      return NextResponse.json({ isCorrect, correctAnswer: mcq.correctAnswer, explanation: mcq.explanation });
    }

    if (action === 'active_recall') {
      const result = await evaluateActiveRecall(body.topic || '', body.answer || '');
      const db = readDb();
      if (result.foundInTextbooks) {
        updateTopicPerformance(
          db,
          body.topic || 'General Pharmacology',
          result.score >= 60,
          result.missingConcepts[0]
        );
        writeDb(db);
      }
      return NextResponse.json(result);
    }

    if (action === 'update_study_plan') {
      const db = readDb();
      const plan = db.studyPlan;
      if (typeof body.mbbsYear === 'string') plan.mbbsYear = body.mbbsYear;
      if (typeof body.examDate === 'string') plan.examDate = body.examDate;
      if (typeof body.dailyMinutes === 'number') plan.dailyMinutes = body.dailyMinutes;
      if (Array.isArray(body.priorityTopics)) plan.priorityTopics = body.priorityTopics;
      if (typeof body.toggleItemId === 'string') {
        const item = plan.items.find((i) => i.id === body.toggleItemId);
        if (item) item.completed = !item.completed;
        const today = new Date().toISOString().slice(0, 10);
        if (plan.lastStudyDate !== today) {
          plan.streakDays += 1;
          plan.lastStudyDate = today;
        }
      }
      if (body.regenerate) {
        const weakTopics = [...db.performance]
          .sort((a, b) => a.accuracy - b.accuracy)
          .map((p) => p.topic);
        const topics = Array.from(new Set([...weakTopics, ...plan.priorityTopics, 'Autonomic Pharmacology', 'Antimicrobials']));
        const mins = plan.dailyMinutes || 50;
        plan.items = [
          {
            id: 'sp-1',
            durationMinutes: Math.max(5, Math.round(mins * 0.2)),
            activity: `${topics[0]} flashcards (SRS)`,
            mode: 'flashcards',
            topic: topics[0],
            completed: false,
          },
          {
            id: 'sp-2',
            durationMinutes: Math.max(10, Math.round(mins * 0.3)),
            activity: `${topics[1] || topics[0]} chapter revision`,
            mode: 'chapter_revision',
            topic: topics[1] || topics[0],
            completed: false,
          },
          {
            id: 'sp-3',
            durationMinutes: Math.max(5, Math.round(mins * 0.2)),
            activity: `10 MCQs on ${topics[2] || topics[0]}`,
            mode: 'mcq',
            topic: topics[2] || topics[0],
            completed: false,
          },
          {
            id: 'sp-4',
            durationMinutes: Math.max(10, Math.round(mins * 0.3)),
            activity: `3 patient consultations in 3D Clinic`,
            mode: 'clinic_3d',
            topic: topics[0],
            completed: false,
          },
        ];
      }
      plan.updatedAt = new Date().toISOString();
      writeDb(db);
      return NextResponse.json({ studyPlan: plan });
    }

    return NextResponse.json({ error: 'Unknown study action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Study API error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
