// Lists with at least one item, such as one per scheme.
export type NonEmpty<T> = [T, ...T[]];

export function nonEmpty<T>(items: T[]): NonEmpty<T> | null {
    const [first, ...rest] = items;
    return first === undefined ? null : [first, ...rest];
}

export function mapNonEmpty<T, U>([first, ...rest]: NonEmpty<T>, f: (item: T) => U): NonEmpty<U> {
    return [f(first), ...rest.map(f)];
}
