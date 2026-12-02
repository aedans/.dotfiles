// One source of events shared by everything watching it, so that work done
// every frame (following the workspace position, fading schemes) is done once
// however many parts of the extension follow it. The source starts with its
// first watcher and stops after its last; a watcher joining later is first
// told the latest event of each kind.

export type Event = {kind: string};

// Starts emitting events; returns a function that stops it.
export type Source<E extends Event> = (emit: (event: E) => void) => () => void;

// Watches events until the returned function is called.
export type Watch<E extends Event> = (listener: (event: E) => void) => () => void;

export function share<E extends Event>(source: Source<E>): Watch<E> {
    const listeners = new Set<(event: E) => void>();
    const latest = new Map<E['kind'], E>();
    let stop: (() => void) | null = null;
    const emit = (event: E) => {
        latest.set(event.kind, event);
        listeners.forEach(listener => listener(event));
    };

    return listener => {
        listeners.add(listener);
        if (stop)
            latest.forEach(event => listener(event));
        else
            stop = source(emit);
        return () => {
            if (!listeners.delete(listener) || listeners.size)
                return;
            stop?.();
            stop = null;
            latest.clear();
        };
    };
}
