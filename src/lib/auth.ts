import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { prisma } from './prisma';

const SESSION_COOKIE = 'medcore_session';
const DEFAULT_SECRET = 'medcore-dev-secret-change-in-production-32chars';

function getAuthSecret(): string {
  return process.env.AUTH_SECRET || DEFAULT_SECRET;
}

export function signToken(payload: string): string {
  const sig = crypto
    .createHmac('sha256', getAuthSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifySignedToken(signed: string): string | null {
  const idx = signed.lastIndexOf('.');
  if (idx === -1) return null;
  const payload = signed.slice(0, idx);
  const expected = signToken(payload);
  if (expected.length !== signed.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signed))) {
    return null;
  }
  return payload;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSessionForUser(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await prisma.session.create({
    data: {
      userId,
      token: rawToken,
      expiresAt,
    },
  });
  const signed = signToken(rawToken);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
  return rawToken;
}

/**
 * Returns the authenticated user, or provisions a persistent local MBBS student
 * session on first visit so the user enters the 3D Clinic immediately without
 * a blocking login wall, while supporting full multi-user Sign Up / Sign In.
 */
export async function getOrCreateCurrentUser() {
  try {
    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(SESSION_COOKIE)?.value;
    if (rawCookie) {
      const token = verifySignedToken(rawCookie);
      if (token) {
        const session = await prisma.session.findUnique({
          where: { token },
          include: {
            user: {
              include: {
                doctorProfile: true,
                userSettings: true,
                levelProgress: true,
                dailyStreak: true,
                voicePreference: true,
                audioPreference: true,
              },
            },
          },
        });
        if (session && session.expiresAt > new Date()) {
          return session.user;
        }
      }
    }
  } catch {
    // Fall through to default local doctor user
  }

  // Ensure default resident doctor user exists
  const demoEmail = 'resident@medcore.local';
  let user = await prisma.user.findUnique({
    where: { email: demoEmail },
    include: {
      doctorProfile: true,
      userSettings: true,
      levelProgress: true,
      dailyStreak: true,
      voicePreference: true,
      audioPreference: true,
    },
  });

  if (!user) {
    const passwordHash = await hashPassword('medcore-resident');
    user = await prisma.user.create({
      data: {
        email: demoEmail,
        name: 'Dr. Ananya Rao',
        passwordHash,
        doctorProfile: {
          create: {
            displayName: 'Dr. Ananya Rao',
            mbbsYear: '2nd Year MBBS',
            gender: 'female',
            skinTone: '#e0ac69',
            hairStyle: 'neat',
            clothing: 'scrubs_teal',
            labCoat: true,
            accessory: 'stethoscope',
          },
        },
        userSettings: { create: {} },
        levelProgress: { create: { level: 1, totalXp: 120 } },
        dailyStreak: { create: { streakDays: 1 } },
        voicePreference: { create: {} },
        audioPreference: { create: {} },
      },
      include: {
        doctorProfile: true,
        userSettings: true,
        levelProgress: true,
        dailyStreak: true,
        voicePreference: true,
        audioPreference: true,
      },
    });
  }

  return user;
}
