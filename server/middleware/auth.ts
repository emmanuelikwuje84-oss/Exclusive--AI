import type { NextFunction, Request, Response } from 'express';
import { store } from '../store.ts';
import type { SessionRecord, UserRecord } from '../types.ts';

export interface AuthenticatedRequest extends Request {
  user?: UserRecord;
  session?: SessionRecord;
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const cookies = cookieHeader.split(';').map((c) => c.trim());
    for (const cookie of cookies) {
      if (cookie.startsWith('exclusive_session=')) {
        return decodeURIComponent(cookie.slice('exclusive_session='.length));
      }
    }
  }
  return null;
}

function attachSession(req: AuthenticatedRequest): { user: UserRecord; session: SessionRecord } | null {
  const token = extractSessionToken(req);
  if (!token) return null;
  const session = store.getSession(token);
  if (!session) return null;
  const user = store.getUserById(session.userId);
  if (!user) return null;
  req.user = user;
  req.session = session;
  return { user, session };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const attached = attachSession(req);
  if (!attached) {
    return res.status(401).json({ error: 'Please sign in or continue as guest to access EXCLUSIVE AI.' });
  }
  next();
}

export function requireRegisteredUser(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const attached = attachSession(req);
  if (!attached) {
    return res.status(401).json({ error: 'Authentication required. Please sign in to access this feature.' });
  }
  if (attached.session.isGuest || attached.user.isGuest) {
    return res.status(403).json({
      error: 'This feature requires a registered EXCLUSIVE AI account. Guest sessions are temporary and cannot store saved data.',
      requiresAccount: true,
    });
  }
  next();
}
