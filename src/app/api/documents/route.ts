import { NextRequest, NextResponse } from 'next/server';
import { ingestTextbookDocument } from '@/lib/ingestion';
import { readDb, searchChunksHybrid, writeDb } from '@/lib/store';

const SAMPLE_TEXTBOOK_CONTENT = `
Katzung & Trevor's Basic & Clinical Pharmacology - Sample MBBS Study Extract (15th Edition)
Author: Bertram G. Katzung

--- Page 1 ---
Chapter 8: Cholinoceptor-Blocking Drugs (Antimuscarinics)
Atropine is the prototype muscarinic antagonist.
Mechanism of action: Competitive antagonist at muscarinic acetylcholine receptors (M1, M2, M3). It blocks parasympathetic (cholinergic) effects on smooth muscle, cardiac muscle, and exocrine glands.
Indications: Organophosphate poisoning (antidote), bradycardia, preanesthetic medication, iridocyclitis (mydriasis and cycloplegia).
Contraindications: Narrow-angle (angle-closure) glaucoma, benign prostatic hyperplasia (urinary retention), paralytic ileus, myasthenia gravis.
Adverse effects: Dry mouth (xerostomia), blurred vision, mydriasis, tachycardia, urinary retention, hyperthermia ("hot as a hare, dry as a bone, blind as a bat, mad as a hatter").
Dosage: 0.5 mg to 1 mg IV for symptomatic bradycardia; higher repeated doses (2 mg IV q5-10min) for organophosphate poisoning.
Exam point: Atropine crosses the blood-brain barrier and causes central anticholinergic toxicity; physostigmine is the antidote for central anticholinergic poisoning.

--- Page 2 ---
Chapter 10: Adrenoceptor Antagonists (Beta Blockers)
Propranolol is a non-selective beta-1 and beta-2 adrenergic receptor antagonist.
Metoprolol and Atenolol are cardioselective beta-1 blockers.
Carvedilol and Labetalol block both beta and alpha-1 receptors.
Mechanism of action: Competitive blockade of beta-adrenergic receptors reduces heart rate (negative chronotropy), contractility (negative inotropy), AV nodal conduction, and renin release from juxtaglomerular cells.
Indications: Hypertension, angina pectoris, myocardial infarction, heart failure (metoprolol, carvedilol, bisoprolol), arrhythmias, thyrotoxicosis, migraine prophylaxis, essential tremor.
Contraindications: Bronchial asthma and COPD (especially non-selective beta blockers like propranolol due to beta-2 blockade causing bronchospasm), severe bradycardia, second- or third-degree AV block, decompensated acute heart failure.
Adverse effects: Bronchospasm, bradycardia, AV block, masking of hypoglycemia tachycardia in diabetics, cold extremities, fatigue, rebound hypertension on abrupt withdrawal.
Exam point: Never stop beta blockers abruptly in angina/hypertension; taper gradually to avoid rebound angina or myocardial infarction.

--- Page 3 ---
Chapter 11: Antihypertensive Agents & ACE Inhibitors
Enalapril, Lisinopril, and Ramipril are ACE inhibitors.
Mechanism of action: Inhibit angiotensin-converting enzyme (peptidyl dipeptidase), preventing conversion of angiotensin I to angiotensin II and inhibiting bradykinin degradation. This causes vasodilation, decreased aldosterone secretion, and reduced preload and afterload.
Indications: Hypertension, chronic heart failure (reduces mortality), diabetic nephropathy (nephroprotective by dilating efferent arteriole), post-myocardial infarction remodeling.
Contraindications: Pregnancy (teratogenic - fetal renal dysplasia), bilateral renal artery stenosis (risk of acute renal failure), history of angioedema, hyperkalemia.
Adverse effects: Dry persistent cough (due to accumulated bradykinin), angioedema, hyperkalemia, hypotension (first-dose effect), acute kidney injury in bilateral renal artery stenosis.
Exam point: If a patient develops dry cough on an ACE inhibitor, switch to an Angiotensin Receptor Blocker (ARB) like Losartan, which does not increase bradykinin.

--- Page 4 ---
Chapter 16: Antimigraine Drugs
Sumatriptan is a selective 5-HT1B/1D serotonin receptor agonist (triptan).
Mechanism of action: Activates 5-HT1B/1D receptors on intracranial blood vessels and trigeminal nerve endings, causing cranial vasoconstriction and inhibiting release of vasoactive neuropeptides (CGRP, substance P).
Indications: Acute treatment of moderate-to-severe migraine attacks and cluster headaches.
Contraindications: Coronary artery disease (ischemic heart disease), Prinzmetal (vasospastic) angina, uncontrolled hypertension, cerebrovascular disease, hemiplegic or basilar migraine.
Adverse effects: Chest tightness/pressure, coronary vasospasm, paresthesias, flushing, dizziness.
Drug interactions: Contraindicated within 24 hours of ergotamine or within 2 weeks of MAO-A inhibitors; risk of serotonin syndrome with SSRIs/SNRIs.
Dosage: Sumatriptan 50-100 mg PO or 6 mg SC at onset of migraine headache.

--- Page 5 ---
Chapter 45: Aminoglycosides
Gentamicin, Amikacin, Streptomycin, and Tobramycin are bactericidal aminoglycoside antibiotics.
Mechanism of action: Bind irreversibly to the 30S bacterial ribosomal subunit, inhibiting protein synthesis initiation and causing misreading of mRNA. Require oxygen-dependent active transport into bacteria (ineffective against strict anaerobes).
Indications: Serious Gram-negative aerobic infections (Pseudomonas, Enterobacteriaceae), infective endocarditis (synergistic with beta-lactams), tuberculosis (streptomycin, amikacin).
Contraindications: Myasthenia gravis (worsens neuromuscular blockade), pregnancy (fetal ototoxicity).
Adverse effects: Nephrotoxicity (acute tubular necrosis, usually reversible), Ototoxicity (vestibular and cochlear damage, often irreversible), neuromuscular blockade.
Drug interactions: Loop diuretics (furosemide) potentiate ototoxicity; vancomycin and amphotericin B increase nephrotoxicity.
Exam point: Aminoglycosides exhibit concentration-dependent killing and a prolonged post-antibiotic effect, allowing once-daily dosing.
`;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const query = searchParams.get('q');
  const documentId = searchParams.get('documentId') || undefined;

  const db = readDb();

  if (query && query.trim().length > 0) {
    const results = await searchChunksHybrid(query.trim(), {
      documentId,
      limit: 12,
      minScore: 0.12,
    });
    return NextResponse.json({
      documents: db.documents,
      chapters: db.chapters,
      preferredBookId: db.preferredBookId,
      searchResults: results,
    });
  }

  return NextResponse.json({
    documents: db.documents,
    chapters: db.chapters,
    preferredBookId: db.preferredBookId,
    totalChunks: db.chunks.length,
  });
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      const body = await req.json();
      if (body.action === 'seed_sample') {
        const doc = await ingestTextbookDocument({
          fileName: 'Katzung_Pharmacology_Sample_15th_Ed.txt',
          buffer: Buffer.from(SAMPLE_TEXTBOOK_CONTENT, 'utf-8'),
          title: "Katzung & Trevor's Basic & Clinical Pharmacology (Sample)",
          author: 'Bertram G. Katzung',
          edition: '15th Edition',
          subject: 'Pharmacology',
          tags: ['Pharmacology', 'MBBS 2nd Year', 'Autonomic', 'CVS', 'Antimicrobials'],
        });
        return NextResponse.json({ document: doc }, { status: 201 });
      }
      if (body.action === 'set_preferred' && body.documentId) {
        const db = readDb();
        db.preferredBookId = body.documentId;
        writeDb(db);
        return NextResponse.json({ preferredBookId: db.preferredBookId });
      }
      return NextResponse.json({ error: 'Invalid JSON action' }, { status: 400 });
    }

    const formData = await req.formData();
    const files = formData.getAll('files') as File[];
    const singleFile = formData.get('file') as File | null;
    const uploadFiles = files.length > 0 ? files : singleFile ? [singleFile] : [];

    if (uploadFiles.length === 0) {
      return NextResponse.json({ error: 'No files provided' }, { status: 400 });
    }

    const title = formData.get('title')?.toString();
    const author = formData.get('author')?.toString();
    const edition = formData.get('edition')?.toString();
    const subject = formData.get('subject')?.toString() || 'Pharmacology';
    const tagsRaw = formData.get('tags')?.toString() || '';
    const tags = tagsRaw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const results = [];
    for (const file of uploadFiles) {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const doc = await ingestTextbookDocument({
        fileName: file.name,
        buffer,
        title: uploadFiles.length === 1 ? title : undefined,
        author,
        edition,
        subject,
        tags,
      });
      results.push(doc);
    }

    return NextResponse.json({ documents: results, document: results[0] }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to process document';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
