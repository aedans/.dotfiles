// The environment the extension runs in: GJS, GNOME Shell's modules and
// globals (from @girs), and what this shell's patches add to its modules.
// The gi:// libraries' types are generated from the shell and mutter this
// system runs, patches included (see default.nix).
import '@girs/gjs';
import '@girs/gjs/dom';
import '@girs/gnome-shell/ambient';
import '@girs/gnome-shell/extensions/global';

import type Clutter from '@girs/clutter-51';
import type Cogl from '@girs/cogl-51';
import type Gio from '@girs/gio-2.0';
import type * as Signals from '@girs/gnome-shell/misc/signals';

declare module '@girs/gnome-shell/ui/background' {
    // A workspace's background on a monitor: the image, or null, over the
    // color.
    export type WorkspaceBackground = {file: Gio.File | null; color: Cogl.Color};
    export type WorkspaceMonitor = {width: number; height: number};

    // An image loaded for backgrounds.
    export type BackgroundTexture = {texture: Cogl.Texture; colorState: Clutter.ColorState};

    // The shell's cache of loaded background images, by file, which keeps each
    // once loaded.
    export type BackgroundTextureCache = {
        load(file: Gio.File, cancellable: Gio.Cancellable | null): Promise<BackgroundTexture>;
    };

    // patches/workspace-backgrounds.patch
    export function getBackgroundTextureCache(): BackgroundTextureCache;

    // patches/workspace-backgrounds.patch
    export function setWorkspaceBackgrounds(
        lookup: ((workspaceIndex: number, monitor: WorkspaceMonitor | null) => WorkspaceBackground) | null,
    ): void;
}

// Exported by the shell, missing from @girs.
declare module '@girs/gnome-shell/ui/workspaceAnimation' {
    export const WINDOW_ANIMATION_TIME: number;
    export const WORKSPACE_SPACING: number;
}

// The shell copies the current mode's parameters onto it; @girs leaves them
// out.
declare module '@girs/gnome-shell/ui/sessionMode' {
    interface SessionMode<Mode extends string, S extends Signals.SignalMap<S>> {
        isLocked: boolean;
    }
}
