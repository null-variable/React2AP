type Listener = (data: any) => void;

/** The object makes each registration its own, also when the same function comes twice. */
export type Listeners = Map<string, Set<{ listener: Listener }>>;

export function add(listeners: Listeners, name: string, listener: Listener): () => void {
  const entry = { listener };
  const entries = listeners.get(name) ?? new Set();
  listeners.set(name, entries.add(entry));
  return () => {
    entries.delete(entry);
    if (entries.size === 0 && listeners.get(name) === entries) listeners.delete(name);
  };
}

/** A listener that throws must not keep the data from the others. */
export function notify(listeners: Listeners, name: string, data: unknown): void {
  for (const { listener } of listeners.get(name) ?? []) {
    try {
      listener(data);
    } catch (error) {
      console.error(error);
    }
  }
}
