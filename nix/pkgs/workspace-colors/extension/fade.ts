import Clutter from 'gi://Clutter';
import {WINDOW_ANIMATION_TIME} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import type {Weights} from './color.js';
import type {NonEmpty} from './nonEmpty.js';
import {watchWorkspacePosition} from './position.js';
import type {Scheme} from './schemes.js';
import {share} from './shared.js';

// The colors of what stays on screen while workspaces slide (the dock, the
// cursor, the overview's background; the top bar's slide instead, see
// panelColors.ts) fade together to the scheme of the workspace they're
// heading to, as long as the slide and eased like it. The fade keeps its own
// time rather than following the slide's position, which jumps about as a
// switch starts. What's shown is a blend of schemes, as a weight per scheme: a new heading
// fades on from whatever blend is showing, without passing through the
// workspaces in between. GTK applications fade the same way (see
// stylesheets.nix and gtk-module/terminal.c). Everything that fades watches
// the same fade (see shared.ts), so a switch runs one timeline.

export type FadeHandlers = {
    // Each blend shown, starting with the scheme of the workspace the shell
    // starts on.
    onFade: (weights: Weights) => void;
};

// Watches the fade until the returned function is called.
export type WatchSchemeFade = (handlers: FadeHandlers) => () => void;

type FadeEvent = {kind: 'fade'; weights: Weights};

export const FADE_TIME = WINDOW_ANIMATION_TIME;

function only(length: number, index: number): Weights {
    return Array.from({length}, (_, i) => (i === index ? 1 : 0));
}

function same(a: Weights, b: Weights): boolean {
    return a.length === b.length && a.every((w, i) => w === b[i]);
}

function mix(from: Weights, to: Weights, t: number): Weights {
    return from.map((w, i) => w + ((to[i] ?? w) - w) * t);
}

export function createSchemeFade(schemes: NonEmpty<Scheme>): WatchSchemeFade {
    const watch = share<FadeEvent>(emit => fadeSchemes(schemes, weights => emit({kind: 'fade', weights})));
    return ({onFade}) => watch(({weights}) => onFade(weights));
}

function fadeSchemes(schemes: NonEmpty<Scheme>, onFade: (weights: Weights) => void): () => void {
    let shown: Weights | null = null;
    const show = (weights: Weights) => {
        if (shown && same(shown, weights))
            return;
        shown = weights;
        onFade(weights);
    };

    let timeline: Clutter.Timeline | null = null;
    const stopFading = () => {
        timeline?.stop();
        timeline = null;
    };
    const fadeTo = (from: Weights, target: Weights) => {
        stopFading();
        const fade = new Clutter.Timeline({actor: global.stage, duration: FADE_TIME});
        fade.set_progress_mode(Clutter.AnimationMode.EASE_OUT_CUBIC);
        fade.connect('new-frame', () => show(mix(from, target, fade.get_progress())));
        fade.connect('completed', () => {
            timeline = null;
            show(target);
        });
        timeline = fade;
        fade.start();
    };

    const stopWatching = watchWorkspacePosition({
        onHeading: index => {
            const target = only(schemes.length, index % schemes.length);
            if (shown)
                fadeTo(shown, target);
            else
                show(target);
        },
    });

    return () => {
        stopWatching();
        stopFading();
    };
}
