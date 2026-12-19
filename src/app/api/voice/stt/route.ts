import { NextRequest, NextResponse } from 'next/server';

export async function GET() {
  return NextResponse.json({
    wisprFlowConfigured: Boolean(process.env.WISPR_FLOW_API_KEY),
    elevenLabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY),
    s3Configured: Boolean(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID),
    maxUploadMb: Number(process.env.MAX_TEXTBOOK_UPLOAD_MB || '500'),
  });
}

export async function POST(req: NextRequest) {
  const wisprKey = process.env.WISPR_FLOW_API_KEY;
  if (!wisprKey) {
    return NextResponse.json(
      {
        configured: false,
        provider: 'browser_fallback',
        message:
          'Wispr Flow API key is not configured (requires API access approval). Using browser speech recognition / manual input fallback.',
      },
      { status: 501 }
    );
  }

  try {
    const formData = await req.formData();
    const audio = formData.get('audio') as File | null;
    if (!audio) {
      return NextResponse.json({ error: 'Audio file is required' }, { status: 400 });
    }

    const upstream = new FormData();
    upstream.append('audio', audio);
    upstream.append('language', 'en');
    upstream.append('domain', 'medical');

    const res = await fetch('https://api.wisprflow.ai/v1/transcribe', {
      method: 'POST',
      headers: { Authorization: `Bearer ${wisprKey}` },
      body: upstream,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => 'Wispr Flow transcription error');
      return NextResponse.json({ error: errText }, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json({
      configured: true,
      provider: 'wispr_flow',
      transcript: data.text || data.transcript || '',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'STT failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
