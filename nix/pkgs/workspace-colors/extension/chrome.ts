import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {wallpapersOf} from './backgrounds.js';
import {blend, coglColor, rgb, type Weights} from './color.js';
import {showDockBackdrop, type DockBackdrop} from './dockBackdrop.js';
import {FADE_TIME, watchSchemeFade} from './fade.js';
import type {NonEmpty} from './nonEmpty.js';
import {showPanelBackdrop, type PanelBackdrop} from './panelBackdrop.js';
import {watchWorkspacePosition} from './position.js';
import type {Scheme} from './schemes.js';
import {coversArea, coversPanel, watchWindowCover, type Area} from './windowCover.js';

// The top bar and dock stay on screen while workspaces slide, so their colors
// fade with the cursor's (see fade.ts). Restyling them every frame would match
// their whole subtree against the stylesheets each time, so stylesheet.css
// styles them once: the top bar (and the overview's background around the
// workspaces, which matches it) clear, painted here as its actor's background
// color, and the dock white, recolored here by a colorize effect, which keeps
// its rounded shape.
//
// Over blurred wallpapers (see wallpaperStrip.ts) they keep their colors,
// translucent, easing in and out of it as long as a workspace fade takes. Each
// is solid while a window is behind it on the workspace being headed to (see
// windowCover.ts), so a switch fades its color and its opacity together. As
// the overview shows, following its own progress (gestures included), the top
// bar turns solid where it meets the overview's background, and the dock's
// wallpapers give way to that background.

// A value easing to each new target.
type EasedValue = {
    get: () => number;
    easeTo: (to: number) => void;
    stop: () => void;
};

// What this uses of a dash-to-dock dock, whose container is a child of the
// shell's UI group: its dash and the dash's background.
type DockParts = {dash: St.Widget; background: St.Widget};

// A dock as shown: target, its background's opacity, once eased to.
type Dock = DockParts & {backdrop: DockBackdrop | null; target: number | null};

const DOCK_CONTAINER = 'dashtodockContainer';
const DOCK_EFFECT = 'workspace-colors';

const BLURRED_OPACITY = 0.6;

// Eases a value to each new target, showing every step.
function easedValue(initial: number, show: () => void): EasedValue {
    let value = initial;
    let timeline: Clutter.Timeline | null = null;
    let target = initial;
    const stop = () => {
        timeline?.stop();
        timeline = null;
    };
    const easeTo = (to: number) => {
        if (to === target)
            return;
        stop();
        target = to;
        const from = value;
        const ease = new Clutter.Timeline({actor: global.stage, duration: FADE_TIME});
        ease.set_progress_mode(Clutter.AnimationMode.EASE_OUT_CUBIC);
        ease.connect('new-frame', () => {
            value = from + (target - from) * ease.get_progress();
            show();
        });
        ease.connect('completed', () => {
            timeline = null;
            value = target;
            show();
        });
        timeline = ease;
        ease.start();
    };
    return {get: () => value, easeTo, stop};
}

// Dash-to-dock's own objects, read as it keeps them: null unless actor is a
// dock's container.
function dockPartsOf(actor: Clutter.Actor): DockParts | null {
    if (actor.name !== DOCK_CONTAINER)
        return null;
    const dash: unknown = Reflect.get(actor, 'dash');
    if (!(dash instanceof St.Widget))
        return null;
    const background: unknown = Reflect.get(dash, '_background');
    return background instanceof St.Widget ? {dash, background} : null;
}

// The dock's monitor, and where on the stage it shows, which change as
// dash-to-dock moves it.
function dockMonitor(container: Clutter.Actor): number | null {
    const index: unknown = Reflect.get(container, 'monitorIndex');
    return typeof index === 'number' ? index : null;
}

function dockArea(container: Clutter.Actor): Area | null {
    const box: unknown = Reflect.get(container, 'staticBox');
    if (typeof box !== 'object' || box === null)
        return null;
    const [x1, y1, x2, y2] = ['x1', 'y1', 'x2', 'y2'].map(side => Reflect.get(box, side));
    return typeof x1 === 'number' && typeof y1 === 'number' && typeof x2 === 'number' && typeof y2 === 'number'
        ? {x1, y1, x2, y2} : null;
}

// The dash's background, recolored by this.
function colorizeEffect(background: St.Widget): Clutter.ColorizeEffect {
    const effect = background.get_effect(DOCK_EFFECT);
    if (effect instanceof Clutter.ColorizeEffect)
        return effect;
    const created = new Clutter.ColorizeEffect();
    background.add_effect_with_name(DOCK_EFFECT, created);
    return created;
}

export function enableChrome(schemes: NonEmpty<Scheme>): () => void {
    const panelColors = schemes.map(s => rgb(s.panel));
    const dockColors = schemes.map(s => rgb(s.dock));
    const wallpapers = wallpapersOf(schemes);

    let weights: Weights | null = null;
    // The overview's state runs from 0 (hidden) through 1 (the window picker)
    // to 2 (the app grid), as it animates.
    const overviewState = Main.overview._overview?.controls._stateAdjustment ?? null;
    const overviewProgress = () =>
        Main.overview.visible && overviewState ? Math.min(overviewState.value, 1) : 0;
    let heading = global.workspace_manager.get_active_workspace_index();
    let backdrop: PanelBackdrop | null = null;
    let blurOpacity: EasedValue | null = null;
    const panelTarget = () => backdrop?.shown() && !coversPanel(heading) ? BLURRED_OPACITY : 1;
    const panelOpacity = () => {
        const blurred = blurOpacity?.get() ?? 1;
        return blurred + (1 - blurred) * overviewProgress();
    };
    const paintPanel = () => {
        if (!weights)
            return;
        const color = blend(panelColors, weights);
        Main.panel.set_background_color(coglColor(color, panelOpacity()));
        Main.layoutManager.overviewGroup.set_background_color(coglColor(color));
    };
    const easePanel = () => blurOpacity?.easeTo(panelTarget());
    backdrop = showPanelBackdrop(wallpapers, {onChange: easePanel});
    const panelBlur = easedValue(panelTarget(), paintPanel);
    blurOpacity = panelBlur;

    // Each dock, by its container.
    const docks = new Map<Clutter.Actor, Dock>();
    const paintDock = ({background}: Dock) => {
        if (weights)
            colorizeEffect(background).tint = coglColor(blend(dockColors, weights));
    };
    const dockTarget = (container: Clutter.Actor, dock: Dock) => {
        const monitor = dockMonitor(container);
        const area = dockArea(container);
        const covered = monitor !== null && area !== null && coversArea(heading, monitor, area);
        return dock.backdrop && !covered ? Math.round(255 * BLURRED_OPACITY) : 255;
    };
    const easeDocks = () => docks.forEach((dock, container) => {
        const target = dockTarget(container, dock);
        if (target === dock.target)
            return;
        dock.target = target;
        dock.background.ease({
            opacity: target,
            duration: FADE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
    });
    const fadeDockBackdrops = () => docks.forEach(dock => {
        if (dock.backdrop)
            dock.backdrop.actor.opacity = Math.round(255 * (1 - overviewProgress()));
    });
    const easeChrome = () => {
        easePanel();
        easeDocks();
    };
    const stopWatchingPosition = watchWorkspacePosition({
        onHeading: index => {
            heading = index;
            easeChrome();
        },
    });
    const paint = () => {
        paintPanel();
        docks.forEach(paintDock);
    };
    const followOverview = () => {
        paintPanel();
        fadeDockBackdrops();
    };

    const owner = {};
    const watchDock = (container: Clutter.Actor, parts: DockParts) => {
        const monitor = dockMonitor(container);
        const dockBackdrop = wallpapers && monitor !== null
            ? showDockBackdrop(wallpapers, parts.dash, parts.background, monitor) : null;
        const dock: Dock = {...parts, backdrop: dockBackdrop, target: null};
        docks.set(container, dock);
        container.connectObject('destroy', () => docks.delete(container), owner);
        dock.target = dockTarget(container, dock);
        dock.background.opacity = dock.target;
        paintDock(dock);
        fadeDockBackdrops();
    };
    const watchIfDock = (actor: Clutter.Actor) => {
        const parts = dockPartsOf(actor);
        if (parts)
            watchDock(actor, parts);
    };
    const stopWatchingCover = watchWindowCover(easeChrome);
    overviewState?.connectObject('notify::value', followOverview, owner);
    Main.overview.connectObject('hidden', followOverview, owner);
    // Dash-to-dock recreates its docks on some of its settings changes.
    Main.uiGroup.connectObject('child-added', (_group: Clutter.Actor, child: Clutter.Actor) => watchIfDock(child), owner);

    const stopWatching = watchSchemeFade(schemes, {
        onFade: w => {
            weights = w;
            paint();
        },
    });
    Main.uiGroup.get_children().forEach(watchIfDock);

    return () => {
        stopWatching();
        stopWatchingPosition();
        stopWatchingCover();
        panelBlur.stop();
        backdrop?.destroy();
        overviewState?.disconnectObject(owner);
        Main.overview.disconnectObject(owner);
        Main.uiGroup.disconnectObject(owner);
        [Main.panel, Main.layoutManager.overviewGroup].forEach(actor => actor.set_background_color(null));
        docks.forEach((dock, container) => {
            container.disconnectObject(owner);
            dock.backdrop?.destroy();
            dock.background.remove_effect_by_name(DOCK_EFFECT);
            dock.background.remove_all_transitions();
            dock.background.opacity = 255;
        });
        docks.clear();
    };
}
