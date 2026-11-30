import type Gio from 'gi://Gio';

import {nonEmpty, type NonEmpty} from './nonEmpty.js';

// schemes.json: one scheme per workspace; workspaces past the end wrap
// around. Only panel and dock are required.
//   panel, dock, background    CSS colors
//   image     wallpaper crops, one per screen shape: [{aspect, file, blurred}];
//             each monitor shows the closest, over the background color, and
//             the top bar the blurred one (see panelBackdrop.ts)
//   cursor    the color the cursor theme's accent takes (see cursor.ts)
//   theme     names a theme: the ws-<theme> class given to the shell (see
//             stylesheet.css) and to windows of applications running the GTK
//             module

// A wallpaper cropped to a screen shape (see default.nix): aspect, its width
// over its height; file and blurred, paths of the crop and its blurred copy.
export type Crop = {aspect: number; file: string; blurred: string};

export type Scheme = {
    panel: string;
    dock: string;
    background?: string;
    image?: NonEmpty<Crop>;
    cursor?: string;
    theme?: string;
};

type Fields = {[key: string]: unknown};

function isFields(value: unknown): value is Fields {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function string(fields: Fields, key: string): string {
    const value = fields[key];
    if (typeof value !== 'string')
        throw new Error(`schemes.json: ${key} is not a string`);
    return value;
}

function optionalString(fields: Fields, key: string): string | undefined {
    return fields[key] === undefined ? undefined : string(fields, key);
}

function parseCrop(value: unknown): Crop {
    if (!isFields(value) || typeof value.aspect !== 'number')
        throw new Error('schemes.json: a crop is not {aspect, file, blurred}');
    return {aspect: value.aspect, file: string(value, 'file'), blurred: string(value, 'blurred')};
}

function parseImage(value: unknown): NonEmpty<Crop> | undefined {
    if (value === undefined)
        return undefined;
    const crops = Array.isArray(value) ? nonEmpty(value.map(parseCrop)) : null;
    if (!crops)
        throw new Error('schemes.json: an image is not a list of crops');
    return crops;
}

function parseScheme(value: unknown): Scheme {
    if (!isFields(value))
        throw new Error('schemes.json: a scheme is not an object');
    return {
        panel: string(value, 'panel'),
        dock: string(value, 'dock'),
        background: optionalString(value, 'background'),
        image: parseImage(value.image),
        cursor: optionalString(value, 'cursor'),
        theme: optionalString(value, 'theme'),
    };
}

export function readSchemes(dir: Gio.File): NonEmpty<Scheme> {
    const [, bytes] = dir.get_child('schemes.json').load_contents(null);
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    const schemes = Array.isArray(parsed) ? nonEmpty(parsed.map(parseScheme)) : null;
    if (!schemes)
        throw new Error('schemes.json: not a list of schemes');
    return schemes;
}

// The item for the workspace: workspaces past the end wrap around.
export function forWorkspace<T>(items: NonEmpty<T>, index: number): T {
    return items[index % items.length] ?? items[0];
}

// A field's value per scheme, or null unless every scheme sets it, so that no
// workspace is left showing a stale value.
export function fieldOfAll<K extends keyof Scheme>(
    schemes: NonEmpty<Scheme>,
    field: K,
): NonEmpty<NonNullable<Scheme[K]>> | null {
    const values = schemes.map(s => s[field]);
    const set = values.filter(value => value !== undefined);
    return set.length === values.length ? nonEmpty(set) : null;
}
