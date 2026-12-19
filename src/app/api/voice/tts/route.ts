import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// Configurable ElevenLabs voice IDs per patient demographic
const DEFAULT_VOICE_PROFILES: Record<string, string> = {
  young_male: process.env.ELEVENLABS_VOICE_YOUNG_MALE || 'pNInz6obpgDQGcFmaJgB',
  young_female: process.env.ELEVENLABS_VOICE_YOUNG_FEMALE || '21m00Tcm4TlvDq8ikWAM',
  middle_aged: process.env.ELEVENLABS_VOICE_MIDDLE_AGED || 'VR6AewLTigWG4xSOukaG',
  elderly: process.env.ELEVENLABS_VOICE_ELDERLY || 'ErXwobaYiN019PkySvjV',
  child: process.env.ELEVENLABS_VOICE_CHILD || 'jBpfuIE2acCO8z3wKNLl',
};

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    const body = await req.json();
    const text = String(body.text || '').trim();
    const demographicKey = String(body.demographicKey || 'young_female');
    const customVoiceId = body.voiceId ? String(body.voiceId) : undefined;

    if (!text) {
      return NextResponse.json({ error: 'Text is required for TTS' }, { status: 400 });
    }

    if (!apiKey) {
      return NextResponse.json(
        {
          configured: false,
          error:
            'ElevenLabs API key not configured. Add ELEVENLABS_API_KEY to your server .env file to enable neural patient voices.',
        },
        { status: 501 }
      );
    }

    const dbProfile = await prisma.patientVoiceProfile.findUnique({
      where: { demographicKey },
    });
    const voiceId =
      customVoiceId ||
      dbProfile?.elevenLabsVoiceId ||
      DEFAULT_VOICE_PROFILES[demographicKey] ||
      DEFAULT_VOICE_PROFILES.young_female;

    const elRes = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text: text.slice(0, 1200),
          model_id: 'eleven_multilingual_v2',
          voice_settings: {
            stability: dbProfile?.stability ?? 0.55,
            similarity_boost: dbProfile?.similarityBoost ?? 0.75,
          },
        }),
      }
    );

    if (!elRes.ok || !elRes.body) {
      const errText = await elRes.text().catch(() => 'ElevenLabs request failed');
      return NextResponse.json({ error: errText }, { status: elRes.status || 502 });
    }

    const audioBytes = Buffer.from(await elRes.arrayBuffer());
    const textHash = crypto.createHash('sha256').update(`${voiceId}:${text}`).digest('hex');

    await prisma.cachedAudioMetadata.upsert({
      where: { textHash },
      update: { sizeBytes: audioBytes.length },
      create: {
        textHash,
        voiceId,
        mimeType: 'audio/mpeg',
        sizeBytes: audioBytes.length,
      },
    });

    return new NextResponse(audioBytes, {
      status: 200,
      headers: {
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'TTS failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
