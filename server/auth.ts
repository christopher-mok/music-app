// w firebase configured every request to user data must carry firebase ID token (user id)
// without one (local dev and tests) everyone is the single user 'local', as before accounts existed
// verifying token only need project id. no service accuont key stored here. sdk check signature w google public keys
import type { NextFunction, Request, Response } from 'express';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

// same variable web app reads (src/lib/auth.ts), so the two cannot disagree
const PROJECT_ID = process.env.VITE_FIREBASE_PROJECT_ID;
const auth = PROJECT_ID ? getAuth(initializeApp({ projectId: PROJECT_ID })) : null;

export const authEnabled = auth !== null;

// reject request with no valid token (401). onSignIn told who it is.
// account exists from first request on. currentUser in userRoutes.ts reads ids stored here
export function requireUser(onSignIn: (userId: string, name: string) => void) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!auth) {
      // web app has sign-in on but this server does not. stop, rather than give every account the same data.
      if (req.headers.authorization) {
        console.error('A signed-in request arrived, but VITE_FIREBASE_PROJECT_ID is not set for the server. Check .env and the "server" script in package.json.');
        return res.status(500).json({ error: 'server is not set up for sign-in' });
      }
      return next();
    }
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    try {
      if (!token) throw new Error('no token');
      const { uid, name, email } = await auth.verifyIdToken(token);
      onSignIn(uid, name ?? email?.split('@')[0] ?? 'Listener');
      res.locals.userId = uid;
      next();
    } catch {
      res.status(401).json({ error: 'sign in required' });
    }
  };
}
