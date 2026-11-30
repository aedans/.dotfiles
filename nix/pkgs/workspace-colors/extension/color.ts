import Cogl from 'gi://Cogl';

// Colors as [r, g, b] in 0..255.
export type Rgb = [number, number, number];

// How much each scheme shows in a blend, one weight per scheme, summing to 1
// (see fade.ts).
export type Weights = number[];

export function rgb(css: string): Rgb {
    const [, color] = Cogl.Color.from_string(css);
    return [color.red, color.green, color.blue];
}

// opacity in 0..1.
export function coglColor([red, green, blue]: Rgb, opacity = 1): Cogl.Color {
    return new Cogl.Color({
        red: Math.round(red),
        green: Math.round(green),
        blue: Math.round(blue),
        alpha: Math.round(255 * opacity),
    });
}

// The blend of colors, one per scheme.
export function blend(colors: Rgb[], weights: Weights): Rgb {
    const channel = (i: 0 | 1 | 2) => colors.reduce((sum, color, s) => sum + color[i] * (weights[s] ?? 0), 0);
    return [channel(0), channel(1), channel(2)];
}
