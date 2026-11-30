import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import type {NonEmpty} from './nonEmpty.js';
import {forWorkspace, type Scheme} from './schemes.js';

// Tells GTK applications running the workspace-theme module, and Qt
// applications running the workspace-theme plugin, which theme each of their
// windows should wear: its workspace's theme. Both animate the change, so a
// window moved between workspaces fades to the new theme. GTK application
// windows are named by their GTK object path. Dialogs without one, such as
// file pickers the desktop portal shows for another application, and the
// windows of the GTK applications in TITLED_APPS, are named by title to the
// process showing them; other GTK windows without one are left alone, which
// keeps applications that draw their own look (Firefox, Electron's) as they
// are while their dialogs follow the workspace. Every window of a Qt
// application is named by title to its process's plugin. Mutter draws the
// title bars of X11 windows in a GTK process of its own, which the module
// themes too: each title bar is named by its window's title. A window is named
// only once it's shown, so its process is told the theme of its focused window
// ahead of time, which the module gives its dialogs, and the plugin its
// windows, as they're shown. Windows on all workspaces, and processes without
// the module or plugin, are left alone too.

// The module's and plugin's D-Bus methods, each with its string arguments.
type Call =
    | {method: 'SetWindowTheme'; parameters: [path: string, theme: string]}
    | {method: 'SetToplevelTheme'; parameters: [title: string, theme: string]}
    | {method: 'SetProcessTheme'; parameters: [theme: string]};

const OBJECT_PATH = '/org/hans/WorkspaceTheme';
const INTERFACE = 'org.hans.WorkspaceTheme';
const GTK_PROCESS_BUS_PREFIX = 'org.hans.WorkspaceTheme.P';
const QT_PROCESS_BUS_PREFIX = 'org.hans.WorkspaceTheme.Qt';
// The process drawing X11 windows' title bars.
const FRAMES_BUS = 'org.hans.WorkspaceTheme.Frames';
// Window classes of plain GTK applications without a GTK object path.
// LibreOffice's are its components'; its title bar and menu bar are GTK's.
const TITLED_APPS = new Set(['qemu', 'nm-connection-editor', 'gsconnect',
    ...['startcenter', 'writer', 'calc', 'impress', 'draw', 'math', 'base']
        .map(component => `libreoffice-${component}`)]);

// The theme's name, or '' for none.
function themeOf(schemes: NonEmpty<Scheme>, window: Meta.Window): string {
    const workspace = window.is_on_all_workspaces() ? null : window.get_workspace();
    return workspace ? forWorkspace(schemes, workspace.index()).theme ?? '' : '';
}

function variantOf(parameters: Call['parameters']): GLib.Variant {
    return parameters.length === 1
        ? new GLib.Variant('(s)', parameters)
        : new GLib.Variant('(ss)', parameters);
}

function call(bus: string, {method, parameters}: Call) {
    const session = Gio.DBus.session;
    session.call(bus, OBJECT_PATH, INTERFACE, method, variantOf(parameters), null,
        Gio.DBusCallFlags.NO_AUTO_START, -1, null,
        (_connection, result) => {
            try {
                session.call_finish(result);
            } catch {
                // The process has no module, or no such window.
            }
        });
}

function sendTheme(window: Meta.Window, theme: string) {
    const bus = window.get_gtk_unique_bus_name();
    const path = window.get_gtk_window_object_path();
    const pid = window.get_pid();
    const title = window.get_title() ?? '';
    if (window.get_client_type() === Meta.WindowClientType.X11 && window.decorated)
        call(FRAMES_BUS, {method: 'SetToplevelTheme', parameters: [title, theme]});
    if (bus && path) {
        call(bus, {method: 'SetWindowTheme', parameters: [path, theme]});
        return;
    }
    if (pid <= 0)
        return;
    if (window.get_transient_for() || TITLED_APPS.has(window.get_wm_class() ?? ''))
        call(`${GTK_PROCESS_BUS_PREFIX}${pid}`, {method: 'SetToplevelTheme', parameters: [title, theme]});
    call(`${QT_PROCESS_BUS_PREFIX}${pid}`, {method: 'SetToplevelTheme', parameters: [title, theme]});
}

// The process buses of an application's own window that GTK doesn't name,
// whose new windows the shell can only name once they're shown.
function unnamedProcessBuses(window: Meta.Window): string[] {
    const pid = window.get_pid();
    if (window.get_gtk_window_object_path() || window.get_transient_for() || pid <= 0)
        return [];
    return [`${GTK_PROCESS_BUS_PREFIX}${pid}`, `${QT_PROCESS_BUS_PREFIX}${pid}`];
}

export function enableWindowThemes(schemes: NonEmpty<Scheme>): () => void {
    if (!schemes.some(s => s.theme !== undefined))
        return () => {};

    const owner = {};
    const windows = new Set<Meta.Window>();
    // Process buses told a theme, to clear when disabled.
    const processes = new Set<string>();
    const updateProcess = () => {
        const window = global.display.focus_window;
        for (const bus of window ? unnamedProcessBuses(window) : []) {
            processes.add(bus);
            call(bus, {method: 'SetProcessTheme', parameters: [themeOf(schemes, window)]});
        }
    };
    const update = (window: Meta.Window) => {
        sendTheme(window, themeOf(schemes, window));
        if (window === global.display.focus_window)
            updateProcess();
    };
    const updateTitled = (window: Meta.Window) => {
        if (!window.get_gtk_window_object_path())
            update(window);
    };
    const track = (window: Meta.Window) => {
        windows.add(window);
        window.connectObject(
            'workspace-changed', () => update(window),
            'notify::gtk-window-object-path', () => update(window),
            'notify::gtk-unique-bus-name', () => update(window),
            // Only windows named by title. A window's class or parent can
            // arrive after its title, deciding whether it's named by title at
            // all: Electron's dialogs on Wayland get their parent once it's
            // exported to them, after they're shown.
            'notify::title', () => updateTitled(window),
            'notify::transient-for', () => updateTitled(window),
            'notify::wm-class', () => updateTitled(window),
            'unmanaged', () => {
                window.disconnectObject(owner);
                windows.delete(window);
            }, owner);
        update(window);
    };

    global.display.connectObject(
        'window-created', (_display: Meta.Display, window: Meta.Window) => track(window),
        'notify::focus-window', updateProcess,
        owner);
    global.get_window_actors().forEach(actor => actor.meta_window && track(actor.meta_window));
    updateProcess();

    return () => {
        global.display.disconnectObject(owner);
        windows.forEach(window => {
            window.disconnectObject(owner);
            sendTheme(window, '');
        });
        processes.forEach(bus => call(bus, {method: 'SetProcessTheme', parameters: ['']}));
    };
}
