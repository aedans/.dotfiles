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
// changes (see chrome.ts). Over them, at the overview's progress, is the
// overview's background color, which fades rather than slides (see fade.ts),
// so the bar turns into that background as the overview shows and switches
// with it there. They're shown behind the bar, above its wallpapers (see
// panelBackdrop.ts), while the bar is.

export type PanelColors = {
    // Eases each workspace's part to its opacity, as that may have changed.
    refresh: () => void;
    // How far the overview is shown, from 0 to 1.
    setOverview: (progress: number) => void;
    // The overview's background color, as it fades.
    setOverviewColor: (color: Rgb) => void;
    destroy: () => void;
};

// A workspace's part. target: the opacity last eased to.
type Part = {actor: Clutter.Actor; target: number};

// opacity(index): a workspace's, in 0..1.
export function showPanelColors(colors: NonEmpty<Rgb>, opacity: (index: number) => number): PanelColors {
    const {layoutManager} = Main;
    const {panelBox} = layoutManager;
    const parts = new Map<number, Part>();
    const byte = (value: number) => Math.round(255 * value);

    const strip = createWorkspaceStrip(() => layoutManager.primaryIndex, {
        create: (index, on) => {
            const target = opacity(index);
            const actor = new Clutter.Actor({
                background_color: coglColor(forWorkspace(colors, index)),
                width: on.width,
                height: on.height,
                opacity: byte(target),
            });
            const part = {actor, target};
            parts.set(index, part);
            actor.connect('destroy', () => {
                if (parts.get(index) === part)
                    parts.delete(index);
            });
            return actor;
        },
    });
    const overview = new Clutter.Actor({opacity: 0});
    [strip.actor, overview].forEach(actor => {
        actor.add_constraint(new Clutter.BindConstraint({
            source: panelBox,
            coordinate: Clutter.BindCoordinate.ALL,
        }));
        layoutManager.uiGroup.insert_child_below(actor, panelBox);
    });
    // Both are in the stage's own coordinates.
    const place = () => strip.setOrigin(panelBox.x, panelBox.y);
    const sync = () => {
        strip.actor.visible = panelBox.visible;
        overview.visible = panelBox.visible;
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
            part.actor.ease({opacity: byte(target), duration: FADE_TIME, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
        }),
        setOverview: progress => {
            overview.opacity = byte(progress);
        },
        setOverviewColor: color => {
            overview.background_color = coglColor(color);
        },
        destroy: () => {
            panelBox.disconnectObject(owner);
            overview.destroy();
            strip.destroy();
        },
    };
}
