import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { userRoles, users } from '../db/schema.ts';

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
    // If listed in SUPER_ADMIN_EMAILS env, ensure role is SUPER_ADMIN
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
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer token.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Empty token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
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
