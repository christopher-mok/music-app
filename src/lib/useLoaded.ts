import { useEffect, useState } from 'react';

/** load once when shown. again whenever `deps` change. Null until first answer. */
export function useLoaded<T>(load: () => Promise<T>, deps: unknown[]): T | null {
  const [value, setValue] = useState<T | null>(null);
  useEffect(() => {
    let current = true;
    load()
      .then((v) => current && setValue(v))
      .catch((e) => console.error(e));
    return () => {
      current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}
