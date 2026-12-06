import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WORKSPACE_SPACING} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

import {watchWorkspacePosition} from './position.js';

// An actor per workspace over a monitor, sliding past as the workspaces do,
// for what stays on screen to show each workspace's part of it in step with
// the switch (see wallpaperStrip.ts, panelColors.ts). The strip's actor is
// clipped to where it's placed, showing the part of each workspace's actor
// there as if over the whole monitor; it takes no room in its parent's
// layout. Between workspaces is whatever its style class shows.

// setOrigin(x, y): where the actor is on the stage, as it moves.
export type WorkspaceStrip = {
    actor: St.Widget;
    setOrigin: (x: number, y: number) => void;
    destroy: () => void;
};

export type Monitor = (typeof Main.layoutManager.monitors)[number];

// create: the actor showing a workspace over the monitor, made as the
// workspace is first shown and destroyed with the strip, or as its monitor
// changes; onMonitor runs before those are made for a new monitor.
export type WorkspaceItems = {
    create: (index: number, monitor: Monitor) => Clutter.Actor;
    onMonitor?: (monitor: Monitor | null) => void;
};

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

// monitorIndex: which monitor, as it changes. styleClass: the strip actor's.
export function createWorkspaceStrip(
    monitorIndex: () => number,
    {create, onMonitor = () => {}}: WorkspaceItems,
    styleClass?: string,
): WorkspaceStrip {
    const {layoutManager} = Main;
    const workspaces = global.workspace_manager;
    // GObject rejects an undefined property, so it's left out when not given.
    const actor = new St.Widget({
        ...(styleClass === undefined ? {} : {style_class: styleClass}),
        clip_to_allocation: true,
        width: 0,
        height: 0,
    });

    const currentMonitor = () => layoutManager.monitors[monitorIndex()] ?? null;
    let monitor = currentMonitor();
    onMonitor(monitor);
    const shownItems = new Map<number, Clutter.Actor>();
    const rebuild = () => {
        shownItems.forEach(item => item.destroy());
        shownItems.clear();
        monitor = currentMonitor();
        onMonitor(monitor);
    };
    const itemFor = (index: number, on: Monitor) => {
        const shown = shownItems.get(index);
        if (shown)
            return shown;
        const item = create(index, on);
        actor.add_child(item);
        shownItems.set(index, item);
        return item;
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
        shownItems.forEach((item, index) => {
            item.visible = shown.has(index);
        });
        shown.forEach((offset, index) => {
            const item = itemFor(index, on);
            const along = Math.round(offset * distance) * (rtl && !vertical ? -1 : 1);
            item.set_translation(
                on.x - origin[0] + (vertical ? 0 : along),
                on.y - origin[1] + (vertical ? along : 0),
                0);
            item.show();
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
            [workspaces, layoutManager].forEach(o => o.disconnectObject(owner));
            actor.destroy();
        },
    };
}
