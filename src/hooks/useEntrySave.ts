import { useRef, useState } from 'react';

// Keep an entry's ID if its acknowledgement is lost. A retry can then confirm
// the same row even if the first request reached Sheets.
export function useEntrySave(kind: 'inc' | 'exp') {
  const ids = useRef<Partial<Record<'inc' | 'exp', string>>>({});
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(persist: (id: string) => Promise<void>): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const id = ids.current[kind] ?? `${kind}-${crypto.randomUUID()}`;
      ids.current[kind] = id;
      await persist(id);
      delete ids.current[kind];
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not confirm this entry. Refresh to check it.');
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, save };
}
