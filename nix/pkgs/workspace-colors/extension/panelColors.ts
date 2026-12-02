import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {coglColor, type Rgb} from './color.js';
import {FADE_TIME} from './fade.js';
import type {NonEmpty} from './nonEmpty.js';
import {forWorkspace} from './schemes.js';
import {createWorkspaceStrip} from './workspaceStrip.js';

// The top bar's background: each workspace's color sliding past as the
// workspaces do (see workspaceStrip.ts), so a switch carries the new color in
// with the workspace rather than fading the whole bar. Each workspace's part
// has its own opacity, easing as long as a workspace fade takes when it
// changes (see chrome.ts), and turns solid with the overview's progress. It's
// shown behind the bar, above its wallpapers (see panelBackdrop.ts), while the
// bar is.

export type PanelColors = {
    // Eases each workspace's part to its opacity, as that may have changed.
    refresh: () => void;
    // How far the overview is shown, from 0 to 1.
    setOverview: (progress: number) => void;
    destroy: () => void;
};

// A workspace's part: its color at the opacity asked for, under the same color
// at the overview's progress, which together are as opaque as the one eased
// toward solid by that progress. target: the opacity last eased to.
type Part = {eased: Clutter.Actor; solid: Clutter.Actor; target: number};

// opacity(index): a workspace's, in 0..1.
export function showPanelColors(colors: NonEmpty<Rgb>, opacity: (index: number) => number): PanelColors {
    const {layoutManager} = Main;
    const {panelBox} = layoutManager;
    const parts = new Map<number, Part>();
    let overview = 0;
    const byte = (value: number) => Math.round(255 * value);

    const strip = createWorkspaceStrip(() => layoutManager.primaryIndex, {
        create: (index, on) => {
            const color = coglColor(forWorkspace(colors, index));
            const layer = (alpha: number) => new Clutter.Actor({
                background_color: color,
                width: on.width,
                height: on.height,
                opacity: byte(alpha),
            });
            const target = opacity(index);
            const part = {eased: layer(target), solid: layer(overview), target};
            const item = new Clutter.Actor();
            item.add_child(part.eased);
            item.add_child(part.solid);
            parts.set(index, part);
            item.connect('destroy', () => {
                if (parts.get(index) === part)
                    parts.delete(index);
            });
            return item;
        },
    });
    strip.actor.add_constraint(new Clutter.BindConstraint({
        source: panelBox,
        coordinate: Clutter.BindCoordinate.ALL,
    }));
    layoutManager.uiGroup.insert_child_below(strip.actor, panelBox);
    // Both are in the stage's own coordinates.
    const place = () => strip.setOrigin(panelBox.x, panelBox.y);
    const sync = () => {
        strip.actor.visible = panelBox.visible;
    };
    place();
    sync();

    const owner = {};
    panelBox.connectObject('notify::visible', sync, 'notify::position', place, owner);

    return {
        refresh: () => parts.forEach((part, index) => {
            const target = opacity(index);
            if (target === part.target)
                return;
            part.target = target;
            part.eased.ease({opacity: byte(target), duration: FADE_TIME, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        }),
        setOverview: progress => {
            overview = progress;
            parts.forEach(({solid}) => {
                solid.opacity = byte(progress);
            });
        },
        destroy: () => {
            panelBox.disconnectObject(owner);
            strip.destroy();
        },
    };
}
