import GDesktopEnums from 'gi://GDesktopEnums';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';

import {backgroundOf, loadTexture, type Wallpaper} from './backgrounds.js';
import {mapNonEmpty, type NonEmpty} from './nonEmpty.js';
import {forWorkspace} from './schemes.js';
import {createWorkspaceStrip, type Monitor, type WorkspaceStrip} from './workspaceStrip.js';

// A monitor's workspace wallpapers, blurred and darkened when built (see
// default.nix), sliding past as the workspaces do (see workspaceStrip.ts), for
// the top bar and dock to show through them in place of a live blur of what's
// behind them (see panelBackdrop.ts, dockBackdrop.ts). Blur my Shell's live
// blur shows what's behind them as it changes, so the overview opening, or a
// window closing, swaps it within a couple of frames, and it takes a few more
// to settle, each a jolt beside their own fades; it also blurs every frame
// anything behind them moves. This shows no windows, so they're solid while
// one is behind them (see windowCover.ts, chrome.ts). Between workspaces is
// the switch animation's own gap color.

// monitorIndex: which monitor's wallpapers, as it changes.
export function createWallpaperStrip(wallpapers: NonEmpty<Wallpaper>, monitorIndex: () => number): WorkspaceStrip {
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
    let backgrounds: NonEmpty<Meta.Background> | null = null;

    const strip = createWorkspaceStrip(monitorIndex, {
        onMonitor: monitor => {
            loading.cancel();
            loading = new Gio.Cancellable();
            backgrounds = mapNonEmpty(wallpapers, backgroundFor(monitor));
        },
        create: (index, on) => {
            const wallpaper = new Meta.BackgroundActor({
                meta_display: global.display,
                monitor: on.index,
                width: on.width,
                height: on.height,
            });
            const content = wallpaper.get_content();
            if (backgrounds && content instanceof Meta.BackgroundContent)
                content.background = forWorkspace(backgrounds, index);
            return wallpaper;
        },
    }, 'workspace-animation');

    return {
        ...strip,
        destroy: () => {
            loading.cancel();
            strip.destroy();
        },
    };
}
