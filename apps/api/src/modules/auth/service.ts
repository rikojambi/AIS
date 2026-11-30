import { createHash, randomBytes } from 'node:crypto';
import { compare, hash } from 'bcryptjs';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { refreshTokens, users } from '@ais/schema';
import { db } from '../../db/client.js';
import { badRequest, unauthorized } from '../../errors.js';
import { signAccessToken, issueCsrfToken } from '../../plugins/auth.js';
import { loadIdentity, type Identity } from '../../services/identity.js';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

async function issueTokens(identity: Identity) {
  const sid = randomBytes(12).toString('base64url');
  const accessToken = signAccessToken({
    sub: identity.id,
    username: identity.username,
    fullName: identity.fullName,
    schoolId: identity.schoolId,
    roles: identity.roles,
    permissions: identity.permissions,
    sid,
  });
  const refreshToken = randomBytes(48).toString('base64url');
  await db.insert(refreshTokens).values({
    userId: identity.id,
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
  return {
    accessToken,
    refreshToken,
    csrfToken: issueCsrfToken(),
    identity,
  };
}

export async function login(username: string, password: string) {
  const user = await db.query.users.findFirst({
    where: and(eq(users.username, username), isNull(users.deletedAt)),
  });

  if (!user) {
    throw unauthorized('Username atau password salah.');
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw unauthorized('Akun terkunci sementara. Coba lagi beberapa menit.');
  }

  const valid = await compare(password, user.passwordHash);
  if (!valid) {
    const attempts = user.failedLoginAttempts + 1;
    await db
      .update(users)
      .set({
        failedLoginAttempts: attempts,
        lockedUntil: attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
      })
      .where(eq(users.id, user.id));
    throw unauthorized('Username atau password salah.');
  }

  if (!user.isActive) throw unauthorized('Akun tidak aktif.');

  const identity = await loadIdentity(user.id);
  if (!identity) throw unauthorized('Identitas pengguna tidak ditemukan.');

  await db
    .update(users)
    .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() })
    .where(eq(users.id, user.id));

  return issueTokens(identity);
}

export async function refreshSession(token: string) {
  const tokenHash = hashToken(token);
  const stored = await db.query.refreshTokens.findFirst({
    where: and(
      eq(refreshTokens.tokenHash, tokenHash),
      isNull(refreshTokens.revokedAt),
      gt(refreshTokens.expiresAt, new Date()),
    ),
  });
  if (!stored) throw unauthorized('Sesi refresh tidak valid atau kedaluwarsa.');

  const identity = await loadIdentity(stored.userId);
  if (!identity || !identity.isActive) throw unauthorized('Akun tidak aktif.');

  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.id, stored.id));

  return issueTokens(identity);
}

export async function logout(token?: string): Promise<void> {
  if (!token) return;
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.tokenHash, hashToken(token)));
}

export async function changePassword(
  userId: string,
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  if (newPassword.length < 10) {
    throw badRequest('Password baru minimal 10 karakter.');
  }
  const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
  if (!user) throw unauthorized();
  if (!(await compare(oldPassword, user.passwordHash))) {
    throw badRequest('Password lama tidak benar.');
  }
  const passwordHash = await hash(newPassword, 12);
  await db
    .update(users)
    .set({ passwordHash, mustChangePassword: false, failedLoginAttempts: 0 })
    .where(eq(users.id, userId));
  await db
    .update(refreshTokens)
    .set({ revokedAt: new Date() })
    .where(eq(refreshTokens.userId, userId));
}
