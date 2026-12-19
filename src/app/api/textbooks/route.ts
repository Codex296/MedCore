import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import { getOrCreateCurrentUser } from '@/lib/auth';
import { appendLocalChunk } from '@/lib/object-storage';
import { prisma } from '@/lib/prisma';
import { searchTextbookChunks } from '@/lib/prisma-rag';
import { processTextbookJob } from '@/lib/textbook-worker';

const SAMPLE_EXTRACT = `
Katzung & Trevor's Basic & Clinical Pharmacology - MBBS Study Extract (15th Edition)
Author: Bertram G. Katzung

--- Page 1 ---
Chapter 8: Cholinoceptor-Blocking Drugs (Antimuscarinics)
Atropine is the prototype muscarinic antagonist.
Mechanism of action: Competitive antagonist at muscarinic acetylcholine receptors (M1, M2, M3).
Indications: Organophosphate poisoning (antidote), symptomatic bradycardia, preanesthetic medication.
Contraindications: Narrow-angle glaucoma, benign prostatic hyperplasia, paralytic ileus, myasthenia gravis.
Adverse effects: Dry mouth, blurred vision, mydriasis, tachycardia, urinary retention, hyperthermia.
Dosage: 0.5 mg to 1 mg IV for symptomatic bradycardia; 2 mg IV q5-10min for organophosphate poisoning.
Exam point: Physostigmine is the antidote for central anticholinergic poisoning.

--- Page 2 ---
Chapter 10: Adrenoceptor Antagonists (Beta Blockers)
Propranolol is a non-selective beta-1 and beta-2 adrenergic receptor antagonist.
Metoprolol and Atenolol are cardioselective beta-1 blockers.
Mechanism of action: Competitive blockade of beta-adrenergic receptors reduces heart rate, contractility, AV conduction, and renin release.
Indications: Hypertension, angina pectoris, myocardial infarction, heart failure, thyrotoxicosis, migraine prophylaxis.
Contraindications: Bronchial asthma and COPD (non-selective beta blockers cause bronchospasm), severe bradycardia, second- or third-degree AV block.
Adverse effects: Bronchospasm, bradycardia, AV block, masking of hypoglycemia tachycardia, fatigue.
Exam point: Never stop beta blockers abruptly; taper gradually to avoid rebound angina.

--- Page 3 ---
Chapter 11: Antihypertensive Agents & ACE Inhibitors
Enalapril, Lisinopril, and Ramipril are ACE inhibitors.
Mechanism of action: Inhibit angiotensin-converting enzyme, preventing conversion of angiotensin I to angiotensin II and inhibiting bradykinin degradation.
Indications: Hypertension, chronic heart failure, diabetic nephropathy, post-MI remodeling.
Contraindications: Pregnancy (teratogenic), bilateral renal artery stenosis, history of angioedema, hyperkalemia.
Adverse effects: Dry persistent cough (bradykinin accumulation), angioedema, hyperkalemia, first-dose hypotension.
Exam point: Switch to an ARB like Losartan if dry cough develops.

--- Page 4 ---
Chapter 16: Antimigraine Drugs
Sumatriptan is a selective 5-HT1B/1D serotonin receptor agonist (triptan).
Mechanism of action: Activates 5-HT1B/1D receptors on intracranial blood vessels and trigeminal nerve endings, causing cranial vasoconstriction and inhibiting CGRP release.
Indications: Acute treatment of moderate-to-severe migraine attacks and cluster headaches.
Contraindications: Coronary artery disease, Prinzmetal vasospastic angina, uncontrolled hypertension, cerebrovascular disease.
Adverse effects: Chest tightness, coronary vasospasm, paresthesias, flushing, dizziness.
Dosage: Sumatriptan 50-100 mg PO or 6 mg SC at onset of migraine headache.

--- Page 5 ---
Chapter 45: Aminoglycosides
Gentamicin, Amikacin, and Streptomycin are bactericidal aminoglycoside antibiotics.
Mechanism of action: Bind irreversibly to the 30S bacterial ribosomal subunit, inhibiting protein synthesis initiation. Require oxygen-dependent transport.
Indications: Serious Gram-negative aerobic infections (Pseudomonas, Enterobacteriaceae), infective endocarditis, tuberculosis.
Contraindications: Myasthenia gravis, pregnancy (fetal ototoxicity).
Adverse effects: Nephrotoxicity (acute tubular necrosis), ototoxicity (vestibular and cochlear), neuromuscular blockade.
Exam point: Loop diuretics (furosemide) potentiate aminoglycoside ototoxicity.
`;

export async function GET(req: NextRequest) {
  const user = await getOrCreateCurrentUser();
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim();

  const textbooks = await prisma.textbook.findMany({
    where: { userId: user.id },
    include: {
      files: true,
      chapters: { orderBy: { chapterNumber: 'asc' } },
      jobs: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (q) {
    const searchResults = await searchTextbookChunks(user.id, q, { limit: 12, minScore: 0.12 });
    return NextResponse.json({ textbooks, searchResults });
  }

  return NextResponse.json({ textbooks });
}

export async function POST(req: NextRequest) {
  const user = await getOrCreateCurrentUser();
  const body = await req.json();

  if (body.action === 'seed_sample') {
    const buf = Buffer.from(SAMPLE_EXTRACT, 'utf-8');
    const storageKey = `users/${user.id}/${uuidv4()}_Katzung_Sample_15th_Ed.txt`;
    appendLocalChunk(storageKey, buf, 0);

    const textbook = await prisma.textbook.create({
      data: {
        userId: user.id,
        title: "Katzung & Trevor's Pharmacology (Sample)",
        author: 'Bertram G. Katzung',
        edition: '15th Edition',
        subject: 'Pharmacology',
        processingStatus: 'processing',
        files: {
          create: {
            fileName: 'Katzung_Sample_15th_Ed.txt',
            fileType: 'txt',
            fileSizeBytes: buf.length,
            storageKey,
            storageType: 'local',
            uploadStatus: 'completed',
          },
        },
        jobs: {
          create: {
            status: 'queued',
            progressPct: 5,
            currentStage: 'Queued for extraction',
          },
        },
      },
      include: { jobs: true },
    });

    await processTextbookJob(textbook.jobs[0].id);

    const updated = await prisma.textbook.findUnique({
      where: { id: textbook.id },
      include: { files: true, chapters: true, jobs: true },
    });

    return NextResponse.json({ textbook: updated }, { status: 201 });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
