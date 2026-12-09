import type { Annotation, SourceImage } from './model';

export interface Workspace {
    image: SourceImage;
    annotations: Annotation[];
    nextId: number;
    edited: boolean;
}

/** Colors are spaced across hue and luminance; the first five preserve existing projects. */
export const colorOptions = [
    ['Violet', '#7454df'], ['Teal', '#07897e'], ['Orange', '#cb711b'], ['Blue', '#3373dc'], ['Rose', '#d0417a'], ['Red', '#e53935'],
    ['Emerald', '#16834d'], ['Indigo', '#4338ca'], ['Gold', '#eab308'], ['Cyan', '#0891b2'], ['Magenta', '#c026d3'], ['Lime', '#84cc16'],
    ['Coral', '#fb7185'], ['Sky', '#38bdf8'], ['Amber', '#f59e0b'], ['Purple', '#9333ea'], ['Mint', '#34d399'], ['Brown', '#92400e'],
    ['Navy', '#1e3a8a'], ['Olive', '#64752b'], ['Slate', '#475569'], ['Pink', '#f472b6'], ['Black', '#171717'], ['White', '#ffffff'],
] as const;
export const palette: readonly string[] = colorOptions.map(([, color]) => color);

/** An empty workspace on first launch. Existing work is restored when available. */
export const example: Workspace = {
    image: { src: '', name: '', width: 1, height: 1 }, annotations: [], nextId: 1, edited: false,
};

let database: Promise<IDBDatabase> | undefined;
export function openDatabase() {
    return database ??= new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('markframe-workspace', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('workspace');
        request.onblocked = () => reject(new Error('Local storage is busy in another tab.'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/** Decode locally before adding the image, so unsupported files leave the library intact. */
export async function readImage(file: File): Promise<SourceImage> {
    if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name)) throw new Error('Choose a raster image such as PNG, JPEG, or WebP.');
    const src = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('The image file could not be read.'));
        reader.readAsDataURL(file);
    });
    const image = new Image();
    image.src = src;
    try { await image.decode(); } catch { throw new Error('This file could not be opened as an image. Try a PNG, JPEG, or WebP file.'); }
    const width = image.naturalWidth, height = image.naturalHeight;
    const thumbnailCanvas = document.createElement('canvas');
    const scale = Math.min(1, 96 / Math.max(width, height));
    thumbnailCanvas.width = Math.max(1, Math.round(width * scale));
    thumbnailCanvas.height = Math.max(1, Math.round(height * scale));
    const context = thumbnailCanvas.getContext('2d');
    let thumbnail: string | undefined;
    if (context) {
        context.drawImage(image, 0, 0, thumbnailCanvas.width, thumbnailCanvas.height);
        thumbnail = thumbnailCanvas.toDataURL('image/png');
    }
    return { src, name: file.name || 'pasted-image.png', width, height, thumbnail };
}
