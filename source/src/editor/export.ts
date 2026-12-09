import { badgeLayers, badgeTextColor, contrastStrokeLayers, getBadgePosition, getMarkerMetrics, getStrokeMetrics } from './model';
import type { Annotation, Point, SourceImage } from './model';

/** The list numbers match the marks in the copied image. No extra metadata or instructions. */
export function makePrompt(annotations: readonly Annotation[]): string {
    return annotations.map(({ id, comment, value }) => {
        const lines = comment.trim().split(/\r?\n/);
        const indent = ' '.repeat(String(id).length + 2);
        const note = `${id}. ${lines.join('\n' + indent)}`;
        return value !== undefined && Number.isFinite(value) ? `${note}\n${indent}Value: ${value}` : note;
    }).join('\n');
}

function loadImage(url: string): Promise<HTMLImageElement> {
    const image = new Image();
    return new Promise((resolve, reject) => {
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("The source image could not be loaded."));
        image.src = url;
    });
}

/** The same opaque ink and black/white borders are used in the editor and clipboard PNG. */
function drawGeometry(context: CanvasRenderingContext2D, annotation: Annotation, width: number, height: number): void {
    const { mark, color } = annotation;
    const { strokeWidth, haloWidth } = mark.type === "pin" ? getMarkerMetrics(width, height) : getStrokeMetrics(width, height, annotation.strokeWeight);
    const badge = getBadgePosition(mark, width, height);
    context.save();
    context.lineJoin = "round";
    context.lineCap = "round";
    if (mark.type === "rect") {
        const x = Math.min(mark.start.x, mark.end.x);
        const y = Math.min(mark.start.y, mark.end.y);
        const w = Math.abs(mark.end.x - mark.start.x);
        const h = Math.abs(mark.end.y - mark.start.y);
        context.fillStyle = color;
        context.globalAlpha = 0.12;
        context.fillRect(x, y, w, h);
        context.globalAlpha = 1;
        context.beginPath();
        context.rect(x, y, w, h);
        strokeContrastPath(context, color, strokeWidth, haloWidth);
    } else if (mark.type === "freehand" && mark.points.length > 0) {
        makePath(context, mark.points);
        strokeContrastPath(context, color, strokeWidth * 2, haloWidth);
    } else if (mark.type === "pin" && (badge.x !== mark.point.x || badge.y !== mark.point.y)) {
        makePath(context, [mark.point, badge]);
        strokeContrastPath(context, color, strokeWidth, haloWidth);
    }
    context.restore();
}

function drawBadge(context: CanvasRenderingContext2D, annotation: Annotation, width: number, height: number): void {
    const { mark, color, id } = annotation;
    const { radius, haloWidth, fontSize } = getMarkerMetrics(width, height);
    const badge = getBadgePosition(mark, width, height);
    context.save();
    for (const layer of badgeLayers(color, radius, haloWidth)) {
        context.beginPath();
        context.arc(badge.x, badge.y, layer.radius, 0, Math.PI * 2);
        context.fillStyle = layer.color;
        context.fill();
    }
    const label = String(id);
    const labelSize = Math.min(fontSize, (radius * 2.45) / label.length);
    context.fillStyle = badgeTextColor(color);
    context.font = "700 " + labelSize + "px Arial, Helvetica, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, badge.x, badge.y);
    context.restore();
}

function makePath(context: CanvasRenderingContext2D, points: readonly Point[]): void {
    context.beginPath();
    context.moveTo(points[0].x, points[0].y);
    for (const point of points.slice(1)) context.lineTo(point.x, point.y);
}

function strokeContrastPath(context: CanvasRenderingContext2D, color: string, coreWidth: number, haloWidth: number): void {
    for (const layer of contrastStrokeLayers(color, coreWidth, haloWidth)) {
        context.strokeStyle = layer.color;
        context.lineWidth = layer.width;
        context.stroke();
    }
}

/** Paint at the image's natural resolution, regardless of editor zoom or pan. */
export async function renderAnnotatedPng(source: SourceImage, annotations: readonly Annotation[]): Promise<Blob> {
    const image = await loadImage(source.src);
    const canvas = document.createElement("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not create the image canvas.");
    context.drawImage(image, 0, 0, source.width, source.height);
    for (const annotation of annotations) drawGeometry(context, annotation, source.width, source.height);
    for (const annotation of annotations) drawBadge(context, annotation, source.width, source.height);

    try {
        return await new Promise<Blob>((resolve, reject) => {
            canvas.toBlob((blob) => {
                if (blob) resolve(blob);
                else reject(new Error("The browser could not export this image at its original resolution."));
            }, "image/png");
        });
    } finally {
        canvas.width = 0;
        canvas.height = 0;
    }
}

/** Invoke the clipboard synchronously from the click; PNG rendering can resolve asynchronously. */
export async function copyImage(source: SourceImage, annotations: readonly Annotation[]): Promise<void> {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('Image copying requires a supported browser on HTTPS or localhost.');
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': renderAnnotatedPng(source, annotations) })]);
}

export async function copyNotes(annotations: readonly Annotation[]): Promise<void> {
    if (!navigator.clipboard?.writeText) throw new Error('Text copying is unavailable here.');
    await navigator.clipboard.writeText(makePrompt(annotations));
}
