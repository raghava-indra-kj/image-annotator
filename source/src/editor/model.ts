export interface Point {
    x: number;
    y: number;
}

/** Every position is measured in pixels of the original image. */
export type Mark =
    | { type: "pin"; point: Point }
    | { type: "rect"; start: Point; end: Point }
    | { type: "freehand"; points: Point[] };

export type StrokeWeight = 'thin' | 'medium' | 'thick';

export const strokeWeightOptions = [
    { id: 'thin', label: 'Thin', factor: 0.6, preview: 2 },
    { id: 'medium', label: 'Medium', factor: 1, preview: 4 },
    { id: 'thick', label: 'Thick', factor: 1.5, preview: 6 },
] as const;
export const defaultStrokeWeight: StrokeWeight = 'thin';

/** An absent weight belongs to an older annotation and retains its original appearance. */
export function resolveStrokeWeight(value?: StrokeWeight): StrokeWeight {
    return strokeWeightOptions.find(option => option.id === value)?.id ?? 'medium';
}

/** The colored core and both contrasting outlines scale together in SVG and PNG. */
export function getStrokeMetrics(width: number, height: number, weight?: StrokeWeight) {
    const { strokeWidth, haloWidth } = getMarkerMetrics(width, height);
    const factor = strokeWeightOptions.find(option => option.id === resolveStrokeWeight(weight))!.factor;
    return { strokeWidth: strokeWidth * factor, haloWidth: haloWidth * factor };
}

export interface Annotation {
    id: number;
    mark: Mark;
    comment: string;
    value?: number;
    color: string;
    strokeWeight?: StrokeWeight;
}

export interface SourceImage {
    src: string;
    name: string;
    thumbnail?: string;
    width: number;
    height: number;
}

/** Find the original-image bounds for both viewport navigation and exported notes. */
export function markBounds(mark: Mark) {
    const points = mark.type === "pin" ? [mark.point] : mark.type === "rect" ? [mark.start, mark.end] : mark.points;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const point of points) {
        left = Math.min(left, point.x);
        right = Math.max(right, point.x);
        top = Math.min(top, point.y);
        bottom = Math.max(bottom, point.y);
    }
    return { left, right, top, bottom };
}

/** Share marker dimensions between the editor and the full-resolution image export. */
export function getMarkerMetrics(width: number, height: number) {
    const shortEdge = Math.min(width, height);
    const radius = Math.min(shortEdge * 0.33, Math.max(2, Math.max(width, height) * 0.016));
    return { radius, strokeWidth: radius * 0.14, haloWidth: radius * 0.105, fontSize: radius * 1.13 };
}

/** Keep the entire numbered badge inside the image, even for a mark at its edge. */
export function getBadgePosition(mark: Mark, width: number, height: number): Point {
    const { radius, haloWidth } = getMarkerMetrics(width, height);
    // Leave room for the dual outline and the editor-only selection ring.
    const inset = radius + haloWidth * 3.75;
    let anchor: Point;

    switch (mark.type) {
        case "pin":
            anchor = mark.point;
            break;
        case "rect":
            anchor = { x: Math.min(mark.start.x, mark.end.x), y: Math.min(mark.start.y, mark.end.y) };
            break;
        case "freehand":
            anchor = mark.points[0] ?? { x: 0, y: 0 };
            break;
    }

    return {
        x: Math.min(width - inset, Math.max(inset, anchor.x)),
        y: Math.min(height - inset, Math.max(inset, anchor.y)),
    };
}

/** Select a readable badge foreground for both light and dark colors. */
export function badgeTextColor(color: string): string {
    const rgb = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
    if (!rgb) return '#ffffff';
    const linear = (v: number) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    const [r, g, b] = [0, 2, 4].map(i => linear(parseInt(rgb.slice(i, i + 2), 16) / 255));
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Choose the larger contrast ratio. Pure black and white guarantee >= 4.58:1.
    return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05) ? '#000000' : '#ffffff';
}

/** Opaque contrasting outlines flank the selected ink, regardless of the underlying image. */
export function contrastStrokeLayers(color: string, coreWidth: number, haloWidth: number) {
    return [
        { color: '#000000', width: coreWidth + haloWidth * 4 },
        { color: '#ffffff', width: coreWidth + haloWidth * 2 },
        { color, width: coreWidth },
    ];
}

/** The same concentric, opaque badge layers are used in SVG and exported PNG. */
export function badgeLayers(color: string, radius: number, haloWidth: number) {
    return [
        { color: '#000000', radius: radius + haloWidth * 2 },
        { color: '#ffffff', radius: radius + haloWidth },
        { color, radius },
    ];
}
