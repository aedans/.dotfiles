import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {nonEmpty, type NonEmpty} from './nonEmpty.js';
import {forWorkspace, type Crop, type Scheme} from './schemes.js';

// Each workspace shows its scheme's wallpaper through the shell's
// per-workspace backgrounds (see patches/workspace-backgrounds.patch).
//
// GNOME shows the background from gsettings until extensions enable, so that
// is kept as the image the first workspace shows on the primary monitor.

// A scheme's wallpaper: its image, if any, over its background color.
export type Wallpaper = {color: string; image: NonEmpty<Crop> | undefined};

// Which of a crop's files to show (see default.nix).
export type CropVersion = 'file' | 'blurred';

const SETTINGS_SCHEMA = 'org.gnome.desktop.background';
const SETTINGS_KEYS = ['picture-uri', 'picture-uri-dark'];

// Each scheme's wallpaper, or null unless every scheme sets a background
// color.
export function wallpapersOf(schemes: NonEmpty<Scheme>): NonEmpty<Wallpaper> | null {
    const wallpapers = schemes.flatMap(({background, image}) =>
        background === undefined ? [] : [{color: background, image}]);
    return wallpapers.length === schemes.length ? nonEmpty(wallpapers) : null;
}

// The crop (see default.nix) whose shape is closest to the monitor's, so that
// zooming it to fill the monitor cuts off little more than the crop chose to.
function closestCrop(crops: NonEmpty<Crop>, monitor: Background.WorkspaceMonitor): Crop {
    const mismatch = (crop: Crop) => Math.abs(Math.log(crop.aspect * monitor.height / monitor.width));
    return crops.reduce((best, crop) => mismatch(crop) < mismatch(best) ? crop : best);
}

// The image, zoomed to fill the monitor, over the color, which shows until
// the image has loaded.
export function backgroundOf(
    {color, image}: Wallpaper,
    monitor: Background.WorkspaceMonitor | null,
    version: CropVersion = 'file',
): Background.WorkspaceBackground {
    const [, coglColor] = Cogl.Color.from_string(color);
    const file = image && monitor ? Gio.File.new_for_path(closestCrop(image, monitor)[version]) : null;
    return {file, color: coglColor};
}

// Loads the file's image into the shell's cache (see
// patches/workspace-backgrounds.patch), and shows it unless cancelled first.
export function loadTexture(
    file: Gio.File,
    cancellable: Gio.Cancellable,
    show: (texture: Background.BackgroundTexture) => void,
) {
    Background.getBackgroundTextureCache().load(file, cancellable).then(texture => {
        if (!cancellable.is_cancelled())
            show(texture);
    }).catch((error: unknown) => {
        if (!(error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED)))
            console.error(`workspace-colors: failed to load ${file.get_path()}`, error);
    });
}

function keepStartupBackground(file: Gio.File) {
    const settings = new Gio.Settings({schema_id: SETTINGS_SCHEMA});
    const uri = file.get_uri();
    SETTINGS_KEYS.filter(key => settings.get_string(key) !== uri)
        .forEach(key => settings.set_string(key, uri));
}

export function enableBackgrounds(schemes: NonEmpty<Scheme>): () => void {
    const wallpapers = wallpapersOf(schemes);
    if (!wallpapers)
        return () => {};

    // Loaded up front into the shell's cache, which keeps them, so no
    // workspace waits for its image when first shown.
    const loading = new Gio.Cancellable();
    Main.layoutManager.monitors
        .flatMap(monitor => wallpapers.map(wallpaper => backgroundOf(wallpaper, monitor).file))
        .filter(file => file !== null)
        .forEach(file => loadTexture(file, loading, () => {}));

    Background.setWorkspaceBackgrounds((index, monitor) => backgroundOf(forWorkspace(wallpapers, index), monitor));

    const startup = backgroundOf(wallpapers[0], Main.layoutManager.primaryMonitor);
    if (startup.file)
        keepStartupBackground(startup.file);

    return () => {
        Background.setWorkspaceBackgrounds(null);
        loading.cancel();
    };
}
