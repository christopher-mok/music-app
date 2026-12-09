/**
 * shows app once it is known who is using it. 
 * loading the user's saved data (`init`) starts here, once.
 */
import { type ReactNode, useEffect, useState } from 'react';
import { setUserName } from '../data/catalog';
import { authEnabled, onUser, signIn } from '../lib/auth';
import { init } from '../state/crate';
import { watchSocial } from '../state/social';

let started = false;
function start(name?: string | null) {
  if (started) return;
  started = true;
  if (name) setUserName(name);
  void init();
  watchSocial();
}

export function AuthGate({ children }: { children: ReactNode }) {
  /** undefined until Firebase has said whether signed in. */
  const [signedIn, setSignedIn] = useState<boolean | undefined>(authEnabled ? undefined : true);
  const [error, setError] = useState('');

  useEffect(
    () =>
      onUser((user) => {
        if (user || !authEnabled) start(user?.displayName);
        if (authEnabled) setSignedIn(!!user);
      }),
    [],
  );

  if (signedIn) return <>{children}</>;
  if (signedIn === undefined) return null;
  return (
    <main className="sign-in">
      <h1>Crate</h1>
      <p className="muted">Rank the music you love and get recommendations built from it.</p>
      <button className="btn btn-primary btn-large" onClick={() => signIn().catch(() => setError('Sign-in did not finish. Try again.'))}>
        Sign in with Google
      </button>
      {error && <p className="muted small" role="alert">{error}</p>}
    </main>
  );
}
