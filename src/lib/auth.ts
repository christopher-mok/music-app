import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, type User, getAuth, onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

export const authEnabled = !!config.apiKey;
const auth = authEnabled ? getAuth(initializeApp(config)) : null;

/** call `fn` w the signed-in user (or null) now and on every change. Returns unsubscribe fxn. */
export function onUser(fn: (user: User | null) => void): () => void {
  if (auth) return onAuthStateChanged(auth, fn);
  fn(null);
  return () => {};
}

/** alway shows Google's account chooser, so a second account can be picked on the same browser. */
export function signIn() {
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth!, google);
}

/** reload afterwards. nothing of the last user's state stays in memory. */
export async function signOut() {
  await firebaseSignOut(auth!);
  window.location.reload();
}

/** `fetch` that carries signed-in user's ID token. Firebase refreshes the token when about to expire. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) return fetch(path, init);
  return fetch(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
}
