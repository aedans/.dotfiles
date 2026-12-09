import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {wallpapersOf} from './backgrounds.js';
import {blend, coglColor, rgb, type Weights} from './color.js';
import {showDockBackdrop, type DockBackdrop} from './dockBackdrop.js';
import {FADE_TIME, type WatchSchemeFade} from './fade.js';
import {mapNonEmpty, type NonEmpty} from './nonEmpty.js';
import {showPanelBackdrop} from './panelBackdrop.js';
import {showPanelColors} from './panelColors.js';
import {watchWorkspacePosition} from './position.js';
import type {Scheme} from './schemes.js';
import {coversArea, coversPanel, watchWindowCover, type Area} from './windowCover.js';

// The top bar and dock stay on screen while workspaces slide. The top bar's
// color slides in with each workspace (see panelColors.ts); the dock's, and
// the overview's background around the workspaces, which matches the bar,
// fade with the cursor's (see fade.ts). Restyling them every frame would match
// their whole subtree against the stylesheets each time, so stylesheet.css
// styles them once: the top bar clear, over its colors, the overview's
// background clear, painted here as its actor's background color, and the
// dock white, recolored here by a colorize effect, which keeps its rounded
// shape.
//
// Over blurred wallpapers (see wallpaperStrip.ts) they keep their colors,
// translucent, easing in and out of it as long as a workspace fade takes. Each
// is solid while a window is behind it on its workspace (the dock, on the
// workspace being headed to; see windowCover.ts), so a switch carries its
// opacity along with its color. As the overview shows, following its own
// progress (gestures included), the top bar turns into the overview's
// background, fading with it rather than sliding, and the dock's wallpapers
// give way to that background.

// What this uses of a dash-to-dock dock, whose container is a child of the
// shell's UI group: its dash and the dash's background.
type DockParts = {dash: St.Widget; background: St.Widget};

// A dock as shown: target, its background's opacity, once eased to.
type Dock = DockParts & {backdrop: DockBackdrop | null; target: number | null};

const DOCK_CONTAINER = 'dashtodockContainer';
const DOCK_EFFECT = 'workspace-colors';

const BLURRED_OPACITY = 0.6;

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

// The dock's monitor, and where on the stage it shows (its private
// _staticBox), which change as dash-to-dock moves it.
function dockMonitor(container: Clutter.Actor): number | null {
    const index: unknown = Reflect.get(container, 'monitorIndex');
    return typeof index === 'number' ? index : null;
}

function dockArea(container: Clutter.Actor): Area | null {
    const box: unknown = Reflect.get(container, '_staticBox');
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

export function enableChrome(schemes: NonEmpty<Scheme>, watchFade: WatchSchemeFade): () => void {
    const panelColors = mapNonEmpty(schemes, s => rgb(s.panel));
    const dockColors = schemes.map(s => rgb(s.dock));
    const wallpapers = wallpapersOf(schemes);

    let weights: Weights | null = null;
    // The overview's state runs from 0 (hidden) through 1 (the window picker)
    // to 2 (the app grid), as it animates.
    const overviewState = Main.overview._overview?.controls._stateAdjustment ?? null;
    const overviewProgress = () =>
        Main.overview.visible && overviewState ? Math.min(overviewState.value, 1) : 0;
    let heading = global.workspace_manager.get_active_workspace_index();
    // Each refers to the other only once both are shown.
    const backdrop = showPanelBackdrop(wallpapers, {onChange: () => panel.refresh()});
    const panel = showPanelColors(panelColors, index =>
        backdrop.shown() && !coversPanel(index) ? BLURRED_OPACITY : 1);
    const paintOverview = () => {
        if (!weights)
            return;
        const color = blend(panelColors, weights);
        Main.layoutManager.overviewGroup.set_background_color(coglColor(color));
        panel.setOverviewColor(color);
    };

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
        dock.backdrop?.setDrawn(true);
        dock.background.ease({
            opacity: target,
            duration: FADE_TIME,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            // Also run as a newer ease interrupts it, part way there.
            onComplete: () => dock.backdrop?.setDrawn(dock.background.opacity !== 255),
        });
    });
    const fadeDockBackdrops = () => docks.forEach(dock => {
        if (dock.backdrop)
            dock.backdrop.actor.opacity = Math.round(255 * (1 - overviewProgress()));
    });
    const easeChrome = () => {
        panel.refresh();
        easeDocks();
    };
    const stopWatchingPosition = watchWorkspacePosition({
        onHeading: index => {
            heading = index;
            easeDocks();
        },
    });
    const paint = () => {
        paintOverview();
        docks.forEach(paintDock);
    };
    const followOverview = () => {
        panel.setOverview(overviewProgress());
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
        dockBackdrop?.setDrawn(dock.target !== 255);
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

    const stopWatching = watchFade({
        onFade: w => {
            weights = w;
            paint();
        },
    });
    Main.uiGroup.get_children().forEach(watchIfDock);
    followOverview();

    return () => {
        stopWatching();
        stopWatchingPosition();
        stopWatchingCover();
        panel.destroy();
        backdrop.destroy();
        overviewState?.disconnectObject(owner);
        Main.overview.disconnectObject(owner);
        Main.uiGroup.disconnectObject(owner);
        Main.layoutManager.overviewGroup.set_background_color(null);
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
