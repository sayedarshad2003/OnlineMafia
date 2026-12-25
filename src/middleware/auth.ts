import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';

export interface AuthUserPayload {
  uid: string;
  name?: string;
  email?: string;
  picture?: string;
  isGuest?: boolean;
}

export interface AuthRequest extends Request {
  user?: AuthUserPayload;
}

export function parseGuestToken(token: string): AuthUserPayload | null {
  if (token.startsWith('guest_token_')) {
    try {
      const b64 = token.replace('guest_token_', '');
      const json = Buffer.from(b64, 'base64url').toString('utf-8');
      const data = JSON.parse(json);
      if (data && data.uid) {
        return {
          uid: data.uid,
          name: data.name || data.displayName || 'Guest Villager',
          email: data.email || `${data.uid}@guest.local`,
          picture: data.picture || data.avatarUrl || null,
          isGuest: true,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function createGuestToken(user: { uid: string; displayName: string; email?: string; avatarUrl?: string | null }): string {
  const payload = {
    uid: user.uid,
    name: user.displayName,
    email: user.email || `${user.uid}@guest.local`,
    picture: user.avatarUrl || null,
    isGuest: true,
    iat: Date.now(),
  };
  return `guest_token_${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing token' });
  }

  const token = authHeader.split('Bearer ')[1];

  // 1. Check if token is a Guest Token
  if (token.startsWith('guest_token_')) {
    const guestUser = parseGuestToken(token);
    if (guestUser) {
      req.user = guestUser;
      return next();
    }
    return res.status(401).json({ error: 'Unauthorized: Invalid guest token' });
  }

  // 2. Otherwise verify via Firebase Admin Auth
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = {
      uid: decodedToken.uid,
      name: decodedToken.name,
      email: decodedToken.email,
      picture: decodedToken.picture,
      isGuest: false,
    };
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
};
