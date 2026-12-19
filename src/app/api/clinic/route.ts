import { NextRequest, NextResponse } from 'next/server';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { callConfiguredLLM, searchTextbookChunks, toCitations } from '@/lib/prisma-rag';

const PATIENT_PROFILES = [
  { name: 'Aarav Mehta', age: 29, gender: 'male', bodyType: 'athletic', demographicKey: 'young_male' },
  { name: 'Priya Nair', age: 26, gender: 'female', bodyType: 'slim', demographicKey: 'young_female' },
  { name: 'Rajesh Sharma', age: 52, gender: 'male', bodyType: 'average', demographicKey: 'middle_aged' },
  { name: 'Lakshmi Iyer', age: 68, gender: 'female', bodyType: 'average', demographicKey: 'elderly' },
  { name: 'Kabir Patel', age: 10, gender: 'male', bodyType: 'slim', demographicKey: 'child' },
];

function fuzzyMatch(a: string, b: string): boolean {
  if (!a.trim() || !b.trim()) return false;
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (al.includes(bl) || bl.includes(al)) return true;
  const words = bl.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
  if (words.length === 0) return false;
  const hits = words.filter((w) => al.includes(w));
  return hits.length / words.length >= 0.35;
}

export async function GET() {
  const user = await getOrCreateCurrentUser();

  const [sessions, topicMasteries, achievements, mcqs, flashcards, studyPlan] =
    await Promise.all([
      prisma.simulationSession.findMany({
        where: { userId: user.id },
        include: {
          patientCase: {
            include: { patient: { include: { voiceProfile: true } }, symptoms: true },
          },
          dialogues: { orderBy: { createdAt: 'asc' } },
          evaluation: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.topicMastery.findMany({ where: { userId: user.id } }),
      prisma.userAchievement.findMany({
        where: { userId: user.id },
        include: { achievement: true },
      }),
      prisma.mCQ.findMany({
        include: { options: true },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.flashcard.findMany({
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      prisma.studyPlan.findUnique({ where: { userId: user.id } }),
    ]);

  // Strip answerKeyJson before sending any active case to frontend
  const sanitizedSessions = sessions.map((s) => ({
    id: s.id,
    status: s.status,
    patienceRemaining: s.patienceRemaining,
    startedAt: s.startedAt,
    completedAt: s.completedAt,
    dialogues: s.dialogues,
    evaluation: s.evaluation
      ? {
          score: s.evaluation.score,
          passed: s.evaluation.passed,
          xpAwarded: s.evaluation.xpAwarded,
          feedback: JSON.parse(s.evaluation.feedbackJson),
          citations: JSON.parse(s.evaluation.citationsJson),
        }
      : null,
    patientCase: {
      id: s.patientCase.id,
      caseCode: s.patientCase.caseCode,
      topic: s.patientCase.topic,
      difficulty: s.patientCase.difficulty,
      chiefComplaint: s.patientCase.chiefComplaint,
      vitals: JSON.parse(s.patientCase.vitalsJson),
      patient: s.patientCase.patient,
      revealedSymptoms: s.patientCase.symptoms.filter((sym) => sym.revealed),
    },
  }));

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      doctorProfile: user.doctorProfile,
      userSettings: user.userSettings,
      levelProgress: user.levelProgress,
      dailyStreak: user.dailyStreak,
      voicePreference: user.voicePreference,
      audioPreference: user.audioPreference,
    },
    sessions: sanitizedSessions,
    topicMasteries,
    achievements: achievements.map((ua) => ua.achievement),
    mcqs,
    flashcards,
    studyPlan,
  });
}

export async function POST(req: NextRequest) {
  try {
    const user = await getOrCreateCurrentUser();
    const body = await req.json();
    const action = body.action;

    if (action === 'start_case') {
      const topic = String(body.topic || 'Pharmacology').trim();
      const difficulty = String(body.difficulty || 'medium');

      const chunks = await searchTextbookChunks(user.id, topic, { limit: 4, minScore: 0.06 });
      if (chunks.length === 0) {
        return NextResponse.json(
          {
            error:
              'No uploaded textbook content found to generate a clinical case. Open the Textbook Library drawer and upload a book or load the sample extract first.',
          },
          { status: 400 }
        );
      }

      const primary = chunks[0];
      const drug = primary.entities.drugNames[0] || 'Propranolol';
      const capDrug = drug.charAt(0).toUpperCase() + drug.slice(1);
      const moa = primary.entities.mechanisms[0] || primary.content.slice(0, 180);
      const ci = primary.entities.contraindications[0] || `Hypersensitivity to ${capDrug}`;
      const ae = primary.entities.adverseEffects[0] || 'Dose-dependent adverse reaction';
      const dosage = primary.entities.dosages[0] || 'Standard textbook dosage';
      const indication = primary.entities.indications[0] || primary.section;

      const idx = Math.floor(Math.random() * PATIENT_PROFILES.length);
      const prof = PATIENT_PROFILES[idx];

      const voiceProfile = await prisma.patientVoiceProfile.upsert({
        where: { demographicKey: prof.demographicKey },
        update: {},
        create: {
          demographicKey: prof.demographicKey,
          label: prof.demographicKey.replace('_', ' '),
          elevenLabsVoiceId:
            prof.demographicKey === 'young_male'
              ? 'pNInz6obpgDQGcFmaJgB'
              : prof.demographicKey === 'elderly'
              ? 'ErXwobaYiN019PkySvjV'
              : '21m00Tcm4TlvDq8ikWAM',
        },
      });

      const patient = await prisma.patient.create({
        data: {
          name: prof.name,
          age: prof.age,
          gender: prof.gender,
          bodyType: prof.bodyType,
          appearanceSeed: `${prof.demographicKey}_${Date.now()}`,
          voiceProfileId: voiceProfile.id,
        },
      });

      const caseCount = await prisma.patientCase.count();
      const caseCode = `MC_${String(caseCount + 1).padStart(3, '0')}`;

      const patientCase = await prisma.patientCase.create({
        data: {
          patientId: patient.id,
          caseCode,
          topic: primary.chapter,
          difficulty,
          chiefComplaint: `Presents with symptoms related to ${indication.slice(0, 90)}`,
          historySummary: `Textbook-grounded scenario from ${primary.bookTitle} (${primary.chapter}, p. ${primary.pageNumber}).`,
          examFindings: `Focused clinical exam consistent with ${primary.section}. Monitor vitals carefully before prescribing.`,
          vitalsJson: JSON.stringify({
            bp: '138/86 mmHg',
            hr: '92 bpm',
            rr: '18 /min',
            temp: '98.6 °F',
            spo2: '98%',
          }),
          differentialsJson: JSON.stringify([primary.section, primary.chapter]),
          investigationsJson: JSON.stringify(['Baseline ECG', 'Renal & Hepatic Panel']),
          answerKeyJson: JSON.stringify({
            diagnosis: primary.section || primary.chapter,
            drug: capDrug,
            drugClass: primary.chapter,
            mechanism: moa,
            contraindications: ci,
            adverseEffects: ae,
            dosage,
          }),
          citationsJson: JSON.stringify(toCitations(chunks)),
          verificationStatus: 'approved',
          symptoms: {
            create: [
              {
                symptom: `Primary history clue: ${indication.slice(0, 140)}`,
                trigger: 'history',
                revealed: false,
              },
              {
                symptom: `Important safety check / contraindication: ${ci.slice(0, 140)}`,
                trigger: 'history',
                revealed: false,
              },
              {
                symptom: `Physical exam finding: Consistent with ${primary.section} (check vitals & contraindications).`,
                trigger: 'exam',
                revealed: false,
              },
            ],
          },
        },
      });

      const openingLine = `Doctor, thank you for seeing me. I've been having trouble with ${indication.slice(0, 75).toLowerCase()} and I'm hoping you can help.`;

      const session = await prisma.simulationSession.create({
        data: {
          userId: user.id,
          caseId: patientCase.id,
          status: 'active',
          patienceRemaining: 15,
          dialogues: {
            create: {
              speaker: 'patient',
              message: openingLine,
            },
          },
        },
      });

      return NextResponse.json({ sessionId: session.id, openingLine }, { status: 201 });
    }

    if (action === 'ask_patient') {
      const { sessionId, message } = body;
      const session = await prisma.simulationSession.findUnique({
        where: { id: sessionId },
        include: {
          patientCase: { include: { patient: true, symptoms: true } },
        },
      });
      if (!session || session.userId !== user.id) {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 });
      }

      await prisma.patientDialogue.create({
        data: { sessionId, speaker: 'student', message },
      });

      const lower = String(message).toLowerCase();
      const unrevealed = session.patientCase.symptoms.filter((s) => !s.revealed);
      let newlyRevealedText = '';

      if (unrevealed.length > 0) {
        const match =
          unrevealed.find((s) =>
            lower.includes('allerg') || lower.includes('history') || lower.includes('asthma') || lower.includes('other')
              ? s.trigger === 'history'
              : lower.includes('exam') || lower.includes('chest') || lower.includes('listen')
              ? s.trigger === 'exam'
              : true
          ) || unrevealed[0];

        await prisma.patientSymptom.update({
          where: { id: match.id },
          data: { revealed: true },
        });
        newlyRevealedText = match.symptom;
      }

      const llmReply = await callConfiguredLLM(
        `You are ${session.patientCase.patient.name}, a ${session.patientCase.patient.age}-year-old ${session.patientCase.patient.gender} patient in a hospital clinic. Stay strictly consistent with your case. Never give away the textbook drug name. Respond naturally in 1-2 sentences.`,
        `Student doctor asked: "${message}". Clinical clue to reveal naturally: "${newlyRevealedText || session.patientCase.historySummary}".`
      );

      const reply =
        llmReply ||
        (newlyRevealedText
          ? `Yes doctor — ${newlyRevealedText}`
          : `I've shared everything I noticed so far, doctor. What treatment do you recommend?`);

      await prisma.patientDialogue.create({
        data: { sessionId, speaker: 'patient', message: reply },
      });

      return NextResponse.json({ reply, revealedSymptom: newlyRevealedText || null });
    }

    if (action === 'examine_patient') {
      const { sessionId } = body;
      const session = await prisma.simulationSession.findUnique({
        where: { id: sessionId },
        include: { patientCase: { include: { symptoms: true } } },
      });
      if (!session || session.userId !== user.id) {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 });
      }

      const examSymptoms = session.patientCase.symptoms.filter((s) => s.trigger === 'exam');
      for (const es of examSymptoms) {
        await prisma.patientSymptom.update({ where: { id: es.id }, data: { revealed: true } });
      }

      const note = `Examination completed: ${session.patientCase.examFindings}`;
      await prisma.patientDialogue.create({
        data: { sessionId, speaker: 'system', message: note },
      });

      return NextResponse.json({
        examFindings: session.patientCase.examFindings,
        vitals: JSON.parse(session.patientCase.vitalsJson),
      });
    }

    if (action === 'submit_prescription') {
      const { sessionId, diagnosis, drugName, drugClass, dosage, mechanism, contraindications } = body;
      const session = await prisma.simulationSession.findUnique({
        where: { id: sessionId },
        include: { patientCase: true },
      });
      if (!session || session.userId !== user.id) {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 });
      }

      const key = JSON.parse(session.patientCase.answerKeyJson);
      const citations = JSON.parse(session.patientCase.citationsJson);

      await prisma.prescription.create({
        data: {
          sessionId,
          diagnosis: String(diagnosis || ''),
          items: {
            create: {
              drugName: String(drugName || ''),
              drugClass: String(drugClass || ''),
              dosage: String(dosage || ''),
              mechanism: String(mechanism || ''),
            },
          },
        },
      });

      const checks = [
        {
          field: 'Drug Selection',
          correct: fuzzyMatch(String(drugName || ''), key.drug),
          expected: key.drug,
        },
        {
          field: 'Diagnosis / Condition',
          correct: fuzzyMatch(String(diagnosis || ''), key.diagnosis),
          expected: key.diagnosis,
        },
        {
          field: 'Mechanism of Action',
          correct: fuzzyMatch(String(mechanism || ''), key.mechanism),
          expected: key.mechanism,
        },
        {
          field: 'Contraindication Check',
          correct: fuzzyMatch(String(contraindications || ''), key.contraindications),
          expected: key.contraindications,
        },
      ];

      const passedCount = checks.filter((c) => c.correct).length;
      const score = Math.round((passedCount / checks.length) * 100);
      const passed = checks[0].correct && score >= 50;
      const xpAwarded = passed ? 60 + score : 20;

      const evaluation = await prisma.caseEvaluation.create({
        data: {
          sessionId,
          score,
          passed,
          xpAwarded,
          feedbackJson: JSON.stringify(checks),
          citationsJson: JSON.stringify(citations),
        },
      });

      await prisma.simulationSession.update({
        where: { id: sessionId },
        data: { status: 'completed', completedAt: new Date() },
      });

      await prisma.xPTransaction.create({
        data: {
          userId: user.id,
          amount: xpAwarded,
          reason: `Consultation ${session.patientCase.caseCode} (${score}%)`,
        },
      });

      const lp = await prisma.levelProgress.findUnique({ where: { userId: user.id } });
      const newXp = (lp?.totalXp || 0) + xpAwarded;
      const newLevel = Math.max(1, Math.floor(newXp / 250) + 1);
      await prisma.levelProgress.upsert({
        where: { userId: user.id },
        update: { totalXp: newXp, level: newLevel },
        create: { userId: user.id, totalXp: newXp, level: newLevel },
      });

      const existingMastery = await prisma.topicMastery.findUnique({
        where: { userId_topic: { userId: user.id, topic: session.patientCase.topic } },
      });
      const attempts = (existingMastery?.attempts || 0) + 1;
      const correct = (existingMastery?.correct || 0) + (passed ? 1 : 0);
      await prisma.topicMastery.upsert({
        where: { userId_topic: { userId: user.id, topic: session.patientCase.topic } },
        update: { attempts, correct, accuracy: Math.round((correct / attempts) * 100) },
        create: {
          userId: user.id,
          topic: session.patientCase.topic,
          attempts,
          correct,
          accuracy: Math.round((correct / attempts) * 100),
        },
      });

      return NextResponse.json({
        evaluation: {
          score: evaluation.score,
          passed: evaluation.passed,
          xpAwarded: evaluation.xpAwarded,
          feedback: checks,
          citations,
          disclaimer: 'Educational simulation only — not real clinical patient-care instructions.',
        },
      });
    }

    if (action === 'update_profile') {
      const updated = await prisma.doctorProfile.update({
        where: { userId: user.id },
        data: {
          ...(body.displayName ? { displayName: String(body.displayName) } : {}),
          ...(body.mbbsYear ? { mbbsYear: String(body.mbbsYear) } : {}),
          ...(body.gender ? { gender: String(body.gender) } : {}),
          ...(body.skinTone ? { skinTone: String(body.skinTone) } : {}),
          ...(body.clothing ? { clothing: String(body.clothing) } : {}),
          ...(typeof body.labCoat === 'boolean' ? { labCoat: body.labCoat } : {}),
        },
      });
      return NextResponse.json({ doctorProfile: updated });
    }

    if (action === 'update_settings') {
      const updated = await prisma.userSettings.update({
        where: { userId: user.id },
        data: {
          ...(typeof body.subtitlesEnabled === 'boolean'
            ? { subtitlesEnabled: body.subtitlesEnabled }
            : {}),
          ...(typeof body.allowGeneralFallback === 'boolean'
            ? { allowGeneralFallback: body.allowGeneralFallback }
            : {}),
          ...(typeof body.patienceTimerSeconds === 'number'
            ? { patienceTimerSeconds: body.patienceTimerSeconds }
            : {}),
        },
      });
      return NextResponse.json({ userSettings: updated });
    }

    return NextResponse.json({ error: 'Unknown clinic action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Clinic error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
