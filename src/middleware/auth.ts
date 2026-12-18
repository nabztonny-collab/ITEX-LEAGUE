import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq, gt, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { adminSessions, userRoles, users } from '../db/schema.ts';

export type RoleName = 'SUPER_ADMIN' | 'LEAGUE_ADMIN' | 'EDITOR' | 'TEAM_MANAGER' | 'VIEWER';

export interface DbUserContext {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  roleName: RoleName;
  managedTeamId: number | null;
  isActive: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUserContext;
}

export const ADMIN_SESSION_COOKIE = 'itex_admin_session';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getServerHmacSecret(): string {
  return (
    process.env['SESSION_SECRET'] ||
    process.env['VAPID_PRIVATE_KEY'] ||
    process.env['DATABASE_URL'] ||
    EPHEMERAL_SECRET
  );
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash: derived, salt: s };
}

export function verifyPassword(password: string, storedHash: string, storedSalt: string): boolean {
  if (!storedHash || !storedSalt) return false;
  const candidate = crypto.scryptSync(password, storedSalt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (candidate.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(candidate, storedBuf);
}

export function hashSecretToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateSixDigitCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

const usedCaptchaIds = new Map<string, number>();
function pruneExpiredCaptchas() {
  const now = Date.now();
  for (const [jti, exp] of usedCaptchaIds.entries()) {
    if (exp < now) usedCaptchaIds.delete(jti);
  }
}

export function createCaptchaChallenge(): {
  captchaToken: string;
  imageDataUrl: string;
  expiresAt: string;
} {
  pruneExpiredCaptchas();
  const ops = ['+', '-', '+'] as const;
  const op = ops[crypto.randomInt(0, ops.length)];
  let a = crypto.randomInt(3, 19);
  let b = crypto.randomInt(2, 12);
  if (op === '-' && b >= a) {
    [a, b] = [b + 2, a];
  }
  const answer = op === '+' ? a + b : a - b;
  const promptText = `${a} ${op} ${b} = ?`;

  const jti = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + 5 * 60 * 1000;
  const answerHash = crypto
    .createHmac('sha256', getServerHmacSecret())
    .update(`${jti}:${answer}`)
    .digest('hex');

  const payloadB64 = Buffer.from(JSON.stringify({ jti, exp, answerHash })).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getServerHmacSecret())
    .update(payloadB64)
    .digest('base64url');

  const rot1 = crypto.randomInt(-8, 9);
  const rot2 = crypto.randomInt(-8, 9);
  const lineY1 = crypto.randomInt(10, 44);
  const lineY2 = crypto.randomInt(10, 44);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="54" viewBox="0 0 180 54">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </linearGradient>
    </defs>
    <rect width="180" height="54" rx="10" fill="url(#bg)" stroke="#334155"/>
    <path d="M8 ${lineY1} Q 90 ${lineY2} 172 ${54 - lineY1}" stroke="#3b82f6" stroke-opacity="0.35" stroke-width="2" fill="none"/>
    <path d="M12 ${52 - lineY2} Q 90 ${lineY1} 168 ${lineY2}" stroke="#f5c518" stroke-opacity="0.28" stroke-width="1.5" fill="none"/>
    <circle cx="${crypto.randomInt(20, 160)}" cy="${crypto.randomInt(10, 44)}" r="2" fill="#94a3b8" fill-opacity="0.35"/>
    <circle cx="${crypto.randomInt(20, 160)}" cy="${crypto.randomInt(10, 44)}" r="1.5" fill="#f5c518" fill-opacity="0.35"/>
    <text x="90" y="34" text-anchor="middle" font-family="monospace" font-size="22" font-weight="800" fill="#f8fafc" letter-spacing="3" transform="rotate(${rot1} 90 27) skewX(${rot2})">${promptText}</text>
  </svg>`;

  return {
    captchaToken: `${payloadB64}.${sig}`,
    imageDataUrl: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyCaptchaChallenge(token: unknown, answerInput: unknown): { ok: boolean; error?: string } {
  pruneExpiredCaptchas();
  if (typeof token !== 'string' || !token.includes('.')) {
    return { ok: false, error: 'Security verification challenge is missing or invalid.' };
  }
  const ansStr = String(answerInput ?? '').trim();
  if (!/^-?\d+$/.test(ansStr)) {
    return { ok: false, error: 'Please solve the numeric security check.' };
  }

  const [payloadB64, sig] = token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', getServerHmacSecret())
    .update(payloadB64)
    .digest('base64url');
  if (
    !sig ||
    sig.length !== expectedSig.length ||
    !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))
  ) {
    return { ok: false, error: 'Invalid security challenge signature.' };
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      jti: string;
      exp: number;
      answerHash: string;
    };
    if (!parsed.jti || !parsed.exp || parsed.exp < Date.now()) {
      return { ok: false, error: 'Security check expired. Refresh the challenge and try again.' };
    }
    if (usedCaptchaIds.has(parsed.jti)) {
      return { ok: false, error: 'Security check was already used. Refresh and try again.' };
    }

    const candidateHash = crypto
      .createHmac('sha256', getServerHmacSecret())
      .update(`${parsed.jti}:${Number(ansStr)}`)
      .digest('hex');
    const a = Buffer.from(candidateHash, 'hex');
    const b = Buffer.from(parsed.answerHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, error: 'Incorrect security check answer. Please try again.' };
    }

    usedCaptchaIds.set(parsed.jti, parsed.exp);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Malformed security verification token.' };
  }
}

export async function createAdminSession(userId: number): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSecretToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await db.insert(adminSessions).values({
    tokenHash,
    userId,
    expiresAt,
  });
  return { rawToken, expiresAt };
}

export function setAdminSessionCookie(req: Request, res: Response, rawToken: string, expiresAt: Date) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const maxAge = Math.max(60, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAdminSessionCookie(req: Request, res: Response) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${ADMIN_SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function parseCookieToken(req: Request, cookieName: string): string {
  const raw = req.headers.cookie;
  if (!raw) return '';
  for (const seg of raw.split(';')) {
    const idx = seg.indexOf('=');
    if (idx <= 0) continue;
    const key = seg.slice(0, idx).trim();
    if (key === cookieName) {
      return decodeURIComponent(seg.slice(idx + 1).trim());
    }
  }
  return '';
}

const DEFAULT_ROLES: Array<{ name: RoleName; description: string; permissions: string[] }> = [
  {
    name: 'SUPER_ADMIN',
    description: 'Full platform control including accounts, roles, seasons, teams, fixtures, results, news, and settings.',
    permissions: ['*'],
  },
  {
    name: 'LEAGUE_ADMIN',
    description: 'Manage teams, fixtures, match results, venues, and publish announcements.',
    permissions: ['teams:write', 'fixtures:write', 'results:write', 'news:write', 'notifications:write'],
  },
  {
    name: 'EDITOR',
    description: 'Create, schedule, publish, and archive official news and match reports.',
    permissions: ['news:write', 'notifications:write'],
  },
  {
    name: 'TEAM_MANAGER',
    description: 'View team operations and manage squad players for assigned team.',
    permissions: ['team:manage_own'],
  },
  {
    name: 'VIEWER',
    description: 'Authenticated supporter account without administrative modification privileges.',
    permissions: ['public:read'],
  },
];

export async function ensureRolesExist() {
  for (const r of DEFAULT_ROLES) {
    await db
      .insert(userRoles)
      .values({
        name: r.name,
        description: r.description,
        permissionsJson: JSON.stringify(r.permissions),
      })
      .onConflictDoNothing({ target: userRoles.name });
  }
}

function getEnvSuperAdminEmails(): Set<string> {
  const raw = process.env['SUPER_ADMIN_EMAILS'] || '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export async function findDbUserBySessionToken(rawToken: string): Promise<DbUserContext | null> {
  if (!rawToken) return null;
  const tokenHash = hashSecretToken(rawToken);
  const rows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      displayName: users.displayName,
      photoUrl: users.photoUrl,
      managedTeamId: users.managedTeamId,
      isActive: users.isActive,
      roleName: userRoles.name,
    })
    .from(adminSessions)
    .innerJoin(users, eq(adminSessions.userId, users.id))
    .innerJoin(userRoles, eq(users.roleId, userRoles.id))
    .where(and(eq(adminSessions.tokenHash, tokenHash), gt(adminSessions.expiresAt, new Date())))
    .limit(1);

  if (rows.length === 0) return null;
  const u = rows[0];
  return {
    ...u,
    roleName: u.roleName as RoleName,
  };
}

export async function syncFirebaseUserToDb(decoded: DecodedIdToken): Promise<DbUserContext> {
  await ensureRolesExist();

  const uid = decoded.uid;
  const email = (decoded.email || '').toLowerCase();
  const displayName = decoded.name || email.split('@')[0] || 'ITEX User';
  const photoUrl = decoded.picture || '';

  const envSuperAdmins = getEnvSuperAdminEmails();
  const existingRows = await db
    .select({
      id: users.id,
      uid: users.uid,
      email: users.email,
      displayName: users.displayName,
      photoUrl: users.photoUrl,
      managedTeamId: users.managedTeamId,
      isActive: users.isActive,
      roleName: userRoles.name,
    })
    .from(users)
    .innerJoin(userRoles, eq(users.roleId, userRoles.id))
    .where(eq(users.uid, uid))
    .limit(1);

  if (existingRows.length > 0) {
    const existing = existingRows[0];
    if (email && envSuperAdmins.has(email) && existing.roleName !== 'SUPER_ADMIN') {
      const [superRole] = await db
        .select()
        .from(userRoles)
        .where(eq(userRoles.name, 'SUPER_ADMIN'))
        .limit(1);
      if (superRole) {
        await db
          .update(users)
          .set({ roleId: superRole.id, displayName, photoUrl, updatedAt: new Date() })
          .where(eq(users.id, existing.id));
        return {
          ...existing,
          displayName,
          photoUrl,
          roleName: 'SUPER_ADMIN',
        };
      }
    }

    if (existing.displayName !== displayName || existing.photoUrl !== photoUrl) {
      await db
        .update(users)
        .set({ displayName, photoUrl, updatedAt: new Date() })
        .where(eq(users.id, existing.id));
    }

    return {
      id: existing.id,
      uid: existing.uid,
      email: existing.email,
      displayName,
      photoUrl,
      roleName: existing.roleName as RoleName,
      managedTeamId: existing.managedTeamId,
      isActive: existing.isActive,
    };
  }

  // Also check if an invited co-admin email exists under an invite-uid and upgrade uid if signing in via Google
  if (email) {
    const byEmail = await db
      .select({
        id: users.id,
        uid: users.uid,
        email: users.email,
        displayName: users.displayName,
        photoUrl: users.photoUrl,
        managedTeamId: users.managedTeamId,
        isActive: users.isActive,
        roleName: userRoles.name,
      })
      .from(users)
      .innerJoin(userRoles, eq(users.roleId, userRoles.id))
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (byEmail.length > 0 && byEmail[0].uid.startsWith('local-admin:')) {
      const existing = byEmail[0];
      await db
        .update(users)
        .set({ uid, displayName: existing.displayName || displayName, photoUrl, updatedAt: new Date() })
        .where(eq(users.id, existing.id));
      return {
        ...existing,
        uid,
        displayName: existing.displayName || displayName,
        photoUrl,
        roleName: existing.roleName as RoleName,
      };
    }
  }

  const targetRoleName: RoleName = email && envSuperAdmins.has(email) ? 'SUPER_ADMIN' : 'VIEWER';
  const [roleRow] = await db
    .select()
    .from(userRoles)
    .where(eq(userRoles.name, targetRoleName))
    .limit(1);

  const [inserted] = await db
    .insert(users)
    .values({
      uid,
      email,
      displayName,
      photoUrl,
      roleId: roleRow.id,
      isActive: true,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: { email, displayName, photoUrl, updatedAt: new Date() },
    })
    .returning();

  return {
    id: inserted.id,
    uid: inserted.uid,
    email: inserted.email,
    displayName: inserted.displayName,
    photoUrl: inserted.photoUrl,
    roleName: targetRoleName,
    managedTeamId: inserted.managedTeamId,
    isActive: inserted.isActive,
  };
}

export async function hasAnySuperAdmin(): Promise<boolean> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(users)
    .innerJoin(userRoles, eq(users.roleId, userRoles.id))
    .where(eq(userRoles.name, 'SUPER_ADMIN'));
  return (rows[0]?.count ?? 0) > 0;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;
  const bearerToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
  const cookieToken = parseCookieToken(req, ADMIN_SESSION_COOKIE);

  if (!bearerToken && !cookieToken) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  // 1. Check custom DB-backed admin session token (either Bearer or HttpOnly cookie)
  const candidateSessionTokens = [bearerToken, cookieToken].filter(Boolean);
  for (const sTok of candidateSessionTokens) {
    try {
      const sessionUser = await findDbUserBySessionToken(sTok);
      if (sessionUser) {
        if (!sessionUser.isActive) {
          res.status(403).json({ error: 'Account is deactivated. Contact a Super Admin.' });
          return;
        }
        req.dbUser = sessionUser;
        next();
        return;
      }
    } catch (err) {
      console.error('Session lookup error:', err);
    }
  }

  // 2. Fall back to Firebase ID token verification if Bearer token is present
  if (!bearerToken) {
    res.status(401).json({ error: 'Invalid or expired authentication session.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(bearerToken);
    const dbUser = await syncFirebaseUserToDb(decoded);
    if (!dbUser.isActive) {
      res.status(403).json({ error: 'Account is deactivated. Contact a Super Admin.' });
      return;
    }
    req.firebaseUser = decoded;
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
};

export function requireRoles(...allowedRoles: RoleName[]) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.dbUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.dbUser.roleName)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}. Current role: ${req.dbUser.roleName}.`,
      });
      return;
    }
    next();
  };
}
