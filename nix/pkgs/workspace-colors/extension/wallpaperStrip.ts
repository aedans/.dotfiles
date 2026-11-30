import Clutter from 'gi://Clutter';
import GDesktopEnums from 'gi://GDesktopEnums';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WORKSPACE_SPACING} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import {backgroundOf, loadTexture, type Wallpaper} from './backgrounds.js';
import {mapNonEmpty, type NonEmpty} from './nonEmpty.js';
import {watchWorkspacePosition} from './position.js';
import {forWorkspace} from './schemes.js';

// A monitor's workspace wallpapers, blurred and darkened when built (see
// default.nix), sliding past as the workspaces do, for the top bar and dock to
// show through them in place of a live blur of what's behind them (see
// panelBackdrop.ts, dockBackdrop.ts). Blur my Shell's live blur shows what's
// behind them as it changes, so the overview opening, or a window closing,
// swaps it within a couple of frames, and it takes a few more to settle, each
// a jolt beside their own fades; it also blurs every frame anything behind
// them moves. This shows no windows, so they're solid while one is behind them
// (see windowCover.ts, chrome.ts).
//
// The strip's actor is clipped to where it's placed, showing the part of each
// wallpaper there as if over the whole monitor; it takes no room in its
// parent's layout. Between workspaces is the switch animation's own gap color.

// setOrigin(x, y): where the actor is on the stage, as it moves.
export type WallpaperStrip = {
    actor: St.Widget;
    setOrigin: (x: number, y: number) => void;
    destroy: () => void;
};

type Monitor = (typeof Main.layoutManager.monitors)[number];

// A workspace shown, and its offset from the monitor in workspace widths
// (heights, laid out vertically).
type Placement = [index: number, offset: number];

// A switch straight to a workspace further away (e.g. from the keyboard) slides
// it in beside the one it leaves, as the shell does, the position passing
// through those between while shown.
type Jump = {from: number; to: number};

function placements(position: number, jump: Jump | null): Placement[] {
    if (jump) {
        const t = (position - jump.from) / (jump.to - jump.from);
        const direction = Math.sign(jump.to - jump.from);
        return [[jump.from, -t * direction], [jump.to, (1 - t) * direction]];
    }
    const index = Math.floor(position);
    return [[index, index - position], [index + 1, index + 1 - position]];
}

const between = (value: number, a: number, b: number) => (value - a) * (value - b) <= 0;

// monitorIndex: which monitor's wallpapers, as it changes.
export function createWallpaperStrip(wallpapers: NonEmpty<Wallpaper>, monitorIndex: () => number): WallpaperStrip {
    const {layoutManager} = Main;
    const workspaces = global.workspace_manager;
    const actor = new St.Widget({
        style_class: 'workspace-animation',
        clip_to_allocation: true,
        width: 0,
        height: 0,
    });

    // A background per wallpaper, loading from the start so that none waits
    // for its image when first shown, and an actor showing it per workspace.
    // Loads for a monitor the strip no longer shows are cancelled.
    let loading = new Gio.Cancellable();
    const backgroundFor = (monitor: Monitor | null) => (wallpaper: Wallpaper) => {
        const {file, color} = backgroundOf(wallpaper, monitor, 'blurred');
        const background = new Meta.Background({meta_display: global.display});
        background.set_color(color);
        if (file) {
            loadTexture(file, loading, ({texture, colorState}) =>
                background.set_texture(texture, GDesktopEnums.BackgroundStyle.ZOOM, colorState));
        }
        return background;
    };
    const currentMonitor = () => layoutManager.monitors[monitorIndex()] ?? null;
    let monitor = currentMonitor();
    let backgrounds = mapNonEmpty(wallpapers, backgroundFor(monitor));
    const shownWallpapers = new Map<number, Meta.BackgroundActor>();
    const rebuild = () => {
        shownWallpapers.forEach(wallpaper => wallpaper.destroy());
        shownWallpapers.clear();
        loading.cancel();
        loading = new Gio.Cancellable();
        monitor = currentMonitor();
        backgrounds = mapNonEmpty(wallpapers, backgroundFor(monitor));
    };
    const wallpaperFor = (index: number, on: Monitor) => {
        const shown = shownWallpapers.get(index);
        if (shown)
            return shown;
        const wallpaper = new Meta.BackgroundActor({
            meta_display: global.display,
            monitor: on.index,
            width: on.width,
            height: on.height,
        });
        const content = wallpaper.get_content();
        if (content instanceof Meta.BackgroundContent)
            content.background = forWorkspace(backgrounds, index);
        actor.add_child(wallpaper);
        shownWallpapers.set(index, wallpaper);
        return wallpaper;
    };

    // Placed by translation, which moves them without a relayout, so that the
    // origin can follow the actor as it's painted.
    let origin: [number, number] = [0, 0];
    let position = workspaces.get_active_workspace_index();
    let jump: Jump | null = null;
    const place = () => {
        if (!monitor)
            return;
        const on = monitor;
        const vertical = workspaces.layout_rows === -1;
        const rtl = Clutter.get_default_text_direction() === Clutter.TextDirection.RTL;
        const spacing = WORKSPACE_SPACING * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const distance = (vertical ? on.height : on.width) + spacing;
        const shown = new Map(placements(position, jump).filter(([index, offset]) =>
            index >= 0 && index < workspaces.n_workspaces && Math.abs(offset) < 1));
        shownWallpapers.forEach((wallpaper, index) => {
            wallpaper.visible = shown.has(index);
        });
        shown.forEach((offset, index) => {
            const wallpaper = wallpaperFor(index, on);
            const along = Math.round(offset * distance) * (rtl && !vertical ? -1 : 1);
            wallpaper.set_translation(
                on.x - origin[0] + (vertical ? 0 : along),
                on.y - origin[1] + (vertical ? along : 0),
                0);
            wallpaper.show();
        });
    };

    const owner = {};
    // A switch activates the workspace it heads to before the position moves.
    workspaces.connectObject('active-workspace-changed', () => {
        const from = Math.round(position);
        const to = workspaces.get_active_workspace_index();
        jump = Math.abs(position - from) < 1e-6 && Math.abs(to - from) > 1 ? {from, to} : null;
    }, owner);
    const stopWatchingPosition = watchWorkspacePosition({
        onMove: p => {
            position = p;
            if (jump && (!between(position, jump.from, jump.to) || Math.abs(position - jump.to) < 1e-6))
                jump = null;
            place();
        },
    });
    layoutManager.connectObject('monitors-changed', () => {
        rebuild();
        place();
    }, owner);

    return {
        actor,
        setOrigin: (x, y) => {
            if (x !== origin[0] || y !== origin[1]) {
                origin = [x, y];
                place();
            }
        },
        destroy: () => {
            stopWatchingPosition();
            loading.cancel();
            [workspaces, layoutManager].forEach(o => o.disconnectObject(owner));
            actor.destroy();
        },
    };
}
