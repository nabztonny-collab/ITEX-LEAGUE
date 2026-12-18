import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

let customAdminSessionToken = '';

export function setCustomAdminSessionToken(token: string) {
  customAdminSessionToken = token.trim();
}

export function clearCustomAdminSessionToken() {
  customAdminSessionToken = '';
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export const logOut = async () => {
  const tokenToRevoke = customAdminSessionToken;
  customAdminSessionToken = '';
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: tokenToRevoke ? { Authorization: `Bearer ${tokenToRevoke}` } : undefined,
    });
  } catch {
    // Best-effort server session revocation
  }
  if (auth.currentUser) {
    await signOut(auth);
  }
};

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  const headers = new Headers(init.headers);

  if (customAdminSessionToken) {
    headers.set('Authorization', `Bearer ${customAdminSessionToken}`);
  } else if (user) {
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}
