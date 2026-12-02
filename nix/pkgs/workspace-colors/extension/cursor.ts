import type Gio from 'gi://Gio';

import {blend, coglColor, rgb} from './color.js';
import type {WatchSchemeFade} from './fade.js';
import type {NonEmpty} from './nonEmpty.js';
import {fieldOfAll, type Scheme} from './schemes.js';

// The cursor's accent fades with the top bar and dock (see fade.ts): mutter
// swaps the cursor theme's accent color for it (see
// patches/cursor-recolor.patch). cursor.json names the theme's accent. Cursors
// that clients draw themselves, such as X11 applications', keep their own
// colors.

function readAccent(dir: Gio.File): string {
    const [, bytes] = dir.get_child('cursor.json').load_contents(null);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const accent = typeof parsed === 'object' && parsed !== null && 'accent' in parsed ? parsed.accent : null;
    if (typeof accent !== 'string')
        throw new Error('cursor.json: accent is not a string');
    return accent;
}

export function enableCursor(dir: Gio.File, schemes: NonEmpty<Scheme>, watchFade: WatchSchemeFade): () => void {
    const cursors = fieldOfAll(schemes, 'cursor');
    if (!cursors)
        return () => {};

    const accent = coglColor(rgb(readAccent(dir)));
    const colors = cursors.map(rgb);
    const tracker = global.backend.get_cursor_tracker();
    const stopWatching = watchFade({
        onFade: weights => tracker.set_recolor(accent, coglColor(blend(colors, weights))),
    });

    return () => {
        stopWatching();
        tracker.set_recolor(null, null);
    };
}
