import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { generatePatientCaseFromTextbooks } from '@/lib/rag';
import { readDb, unlockAchievement, updateTopicPerformance, writeDb } from '@/lib/store';
import type { ConsultationRecord } from '@/types/medcore';

function fuzzyConceptMatch(submitted: string, expected: string): boolean {
  if (!submitted.trim() || !expected.trim()) return false;
  const sub = submitted.toLowerCase();
  const exp = expected.toLowerCase();
  if (sub.includes(exp) || exp.includes(sub)) return true;
  const words = exp
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 3);
  if (words.length === 0) return false;
  const matched = words.filter((w) => sub.includes(w));
  return matched.length / words.length >= 0.35;
}

export async function GET() {
  const db = readDb();
  return NextResponse.json({
    cases: db.cases,
    consultations: db.consultations,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = body.action;

    if (action === 'generate') {
      const topic = body.topic?.toString().trim() || 'Pharmacology';
      const difficulty = (body.difficulty || 'medium') as 'easy' | 'medium' | 'hard';
      const generated = await generatePatientCaseFromTextbooks(topic, difficulty);
      if (!generated) {
        return NextResponse.json(
          {
            error:
              'No uploaded textbook content found to ground this patient case. Please upload a pharmacology textbook in My Medical Library first.',
          },
          { status: 400 }
        );
      }
      return NextResponse.json({ case: generated }, { status: 201 });
    }

    if (action === 'review') {
      const db = readDb();
      const target = db.cases.find((c) => c.caseId === body.caseId);
      if (!target) {
        return NextResponse.json({ error: 'Case not found' }, { status: 404 });
      }
      if (body.status !== 'approved' && body.status !== 'rejected') {
        return NextResponse.json({ error: 'Invalid verification status' }, { status: 400 });
      }
      target.verificationStatus = body.status;
      writeDb(db);
      return NextResponse.json({ case: target });
    }

    if (action === 'evaluate_consultation') {
      const db = readDb();
      const target = db.cases.find((c) => c.caseId === body.caseId);
      if (!target) {
        return NextResponse.json({ error: 'Patient case not found' }, { status: 404 });
      }
      if (target.verificationStatus !== 'approved') {
        return NextResponse.json(
          { error: 'This case is pending verification. Approve it in Case Review before using it as authoritative clinic content.' },
          { status: 400 }
        );
      }

      const ans = body.answers || {};
      const drugSub = String(ans.drug || '').trim();
      const drugMatch =
        fuzzyConceptMatch(drugSub, target.expectedAnswer.drug) ||
        target.acceptableAlternatives.some((alt) => fuzzyConceptMatch(drugSub, alt));

      const classMatch = fuzzyConceptMatch(String(ans.drugClass || ''), target.expectedAnswer.drugClass);
      const moaMatch = fuzzyConceptMatch(String(ans.mechanism || ''), target.expectedAnswer.mechanism);
      const ciMatch = target.expectedAnswer.contraindications.some((c) =>
        fuzzyConceptMatch(String(ans.contraindications || ''), c)
      );
      const aeMatch = target.expectedAnswer.adverseEffects.some((a) =>
        fuzzyConceptMatch(String(ans.adverseEffects || ''), a)
      );

      const feedback = [
        {
          field: 'Drug Selection',
          correct: drugMatch,
          expected: target.expectedAnswer.drug,
          note: drugMatch
            ? 'Correct drug selection.'
            : `Expected ${target.expectedAnswer.drug} (or ${target.acceptableAlternatives.join(', ') || 'textbook alternative'}).`,
        },
        {
          field: 'Drug Class',
          correct: classMatch,
          expected: target.expectedAnswer.drugClass,
          note: classMatch ? 'Accurate drug class.' : `Textbook class: ${target.expectedAnswer.drugClass}`,
        },
        {
          field: 'Mechanism of Action',
          correct: moaMatch,
          expected: target.expectedAnswer.mechanism,
          note: moaMatch ? 'Mechanism matches textbook.' : target.expectedAnswer.mechanism,
        },
        {
          field: 'Contraindications',
          correct: ciMatch,
          expected: target.expectedAnswer.contraindications.join('; '),
          note: ciMatch ? 'Key contraindication identified.' : target.expectedAnswer.contraindications.join('; '),
        },
        {
          field: 'Adverse Effects',
          correct: aeMatch,
          expected: target.expectedAnswer.adverseEffects.join('; '),
          note: aeMatch ? 'Key adverse effect identified.' : target.expectedAnswer.adverseEffects.join('; '),
        },
      ];

      const correctCount = feedback.filter((f) => f.correct).length;
      const score = Math.round((correctCount / feedback.length) * 100);
      const passed = drugMatch && score >= 60;

      const record: ConsultationRecord = {
        id: uuidv4(),
        caseId: target.caseId,
        topic: target.topic,
        mode: body.mode || 'standard',
        submittedAnswers: ans,
        score,
        passed,
        feedback,
        createdAt: new Date().toISOString(),
      };

      db.consultations.unshift(record);
      updateTopicPerformance(db, target.topic, passed, passed ? undefined : target.expectedAnswer.drug);
      unlockAchievement(db, 'first_patient', 'First Consultation', 'Completed your first textbook-grounded 3D clinic consultation.');
      if (passed) {
        unlockAchievement(db, 'clinic_healer', 'Evidence-Based Clinician', 'Successfully treated a patient using verified textbook pharmacology.');
      }
      writeDb(db);

      return NextResponse.json({
        record,
        case: target,
      });
    }

    return NextResponse.json({ error: 'Unknown case action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Case API error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
