import {
    forwardRef,
    useCallback,
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
    type KeyboardEvent,
    type PointerEvent,
} from "react";
import { badgeLayers, badgeTextColor, contrastStrokeLayers, getBadgePosition, getMarkerMetrics, getStrokeMetrics, markBounds, type Annotation, type Mark, type Point, type SourceImage, type StrokeWeight } from "./model";
import "./viewport.css";

export type Tool = "select" | "pan" | "pin" | "rect" | "draw";

export interface ViewportHandle {
    zoomBy: (factor: number) => void;
    setZoom: (percent: number) => void;
    fit: () => void;
    focusMark: (id: number) => void;
}

interface ViewportProps {
    image: SourceImage;
    annotations: Annotation[];
    tool: Tool;
    color: string;
    strokeWeight: StrokeWeight;
    selectedId: number | null;
    onCreate: (mark: Mark) => void;
    onMove?: (id: number, mark: Mark) => void;
    onSelect: (id: number | null) => void;
    onZoomChange: (percent: number) => void;
}

type Camera = { x: number; y: number; scale: number };
type Size = { width: number; height: number };
type MoveGesture = {
    type: "move";
    id: number;
    start: Point;
    sourceAnchor: Point;
    originalMark: Mark;
    bounds: ReturnType<typeof markBounds>;
    dragging: boolean;
};
type Gesture =
    | { type: "pan"; start: Point; origin: Camera }
    | { type: "select"; start: Point; id: number | null; origin: Camera }
    | MoveGesture
    | { type: "mark"; start: Point; mark: Mark }
    | { type: "pinch"; anchor: Point; initialDistance: number; scale: number };

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

function imagePoint(screen: Point, camera: Camera): Point {
    return { x: (screen.x - camera.x) / camera.scale, y: (screen.y - camera.y) / camera.scale };
}

function fittedCamera(view: Size, image: Size): Camera {
    const sideMargin = view.width < 550 ? 10 : 16;
    const verticalMargin = view.height < 320 ? 8 : 14;
    const scale = Math.min(
        Math.max(1, view.width - 2 * sideMargin) / image.width,
        Math.max(1, view.height - 2 * verticalMargin) / image.height,
        32,
    );
    return { x: (view.width - image.width * scale) / 2, y: (view.height - image.height * scale) / 2, scale };
}

function keepImageReachable(camera: Camera, view: Size, image: Size): Camera {
    const stripX = Math.min(32, view.width / 2, image.width * camera.scale / 2);
    const stripY = Math.min(32, view.height / 2, image.height * camera.scale / 2);
    return {
        ...camera,
        x: clamp(camera.x, stripX - image.width * camera.scale, view.width - stripX),
        y: clamp(camera.y, stripY - image.height * camera.scale, view.height - stripY),
    };
}

/** Clamp the translation as a whole so an edge can never flatten a rectangle or stroke. */
function translatedMark(gesture: MoveGesture, source: Point, image: Size): Mark {
    const { bounds, sourceAnchor, originalMark } = gesture;
    const dx = clamp(source.x - sourceAnchor.x, -bounds.left, image.width - bounds.right);
    const dy = clamp(source.y - sourceAnchor.y, -bounds.top, image.height - bounds.bottom);
    if (dx === 0 && dy === 0) return originalMark;
    const translate = (point: Point) => ({ x: point.x + dx, y: point.y + dy });
    switch (originalMark.type) {
        case "pin":
            return { type: "pin", point: translate(originalMark.point) };
        case "rect":
            return { type: "rect", start: translate(originalMark.start), end: translate(originalMark.end) };
        case "freehand":
            return { type: "freehand", points: originalMark.points.map(translate) };
    }
}

function Shape({ mark, color, strokeWidth, haloWidth }: { mark: Mark; color: string; strokeWidth: number; haloWidth: number }) {
    if (mark.type === "rect") {
        const geometry = {
            x: Math.min(mark.start.x, mark.end.x),
            y: Math.min(mark.start.y, mark.end.y),
            width: Math.abs(mark.end.x - mark.start.x),
            height: Math.abs(mark.end.y - mark.start.y),
        };
        return (
            <g>
                <rect {...geometry} fill={color} fillOpacity={0.12} />
                {contrastStrokeLayers(color, strokeWidth, haloWidth).map((layer, index) => (
                    <rect key={index} {...geometry} fill="none" stroke={layer.color} strokeWidth={layer.width} strokeLinejoin="round" />
                ))}
            </g>
        );
    }
    if (mark.type === "freehand") {
        const points = mark.points.map((p) => p.x + "," + p.y).join(" ");
        return (
            <g>
                {contrastStrokeLayers(color, strokeWidth * 2, haloWidth).map((layer, index) => (
                    <polyline key={index} points={points} fill="none" stroke={layer.color} strokeWidth={layer.width} strokeLinecap="round" strokeLinejoin="round" />
                ))}
            </g>
        );
    }
    return null;
}

function PinLeader({ point, center, color, strokeWidth, haloWidth }: { point: Point; center: Point; color: string; strokeWidth: number; haloWidth: number }) {
    if (point.x === center.x && point.y === center.y) return null;
    return <g>{contrastStrokeLayers(color, strokeWidth, haloWidth).map((layer, index) => (
        <line key={index} x1={point.x} y1={point.y} x2={center.x} y2={center.y} stroke={layer.color} strokeWidth={layer.width} strokeLinecap="round" />
    ))}</g>;
}

/** Draw solid badge fills and two concentric borders so no color can disappear into the image. */
function Badge({ center, color, radius, haloWidth }: { center: Point; color: string; radius: number; haloWidth: number }) {
    return <g>{badgeLayers(color, radius, haloWidth).map((layer, index) => (
        <circle key={index} cx={center.x} cy={center.y} r={layer.radius} fill={layer.color} />
    ))}</g>;
}

/** Camera translation is measured in viewport CSS pixels. Annotation coordinates always use the original raster. */
export const Viewport = forwardRef<ViewportHandle, ViewportProps>(function Viewport(
    { image, annotations, tool, color, strokeWeight, selectedId, onCreate, onMove, onSelect, onZoomChange },
    ref,
) {
    const stageRef = useRef<HTMLDivElement>(null);
    const initialCamera = { x: 0, y: 0, scale: 1 };
    const cameraRef = useRef<Camera>(initialCamera);
    const [camera, setCamera] = useState<Camera>(initialCamera);
    const sizeRef = useRef<Size>({ width: 0, height: 0 });
    const zoomCallback = useRef(onZoomChange);
    const isFitted = useRef(true);
    const pointers = useRef(new Map<number, Point>());
    const gesture = useRef<Gesture | null>(null);
    const spaceHeld = useRef(false);
    const [spaceActive, setSpaceActive] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [preview, setPreview] = useState<{ id?: number; mark: Mark } | null>(null);
    const newMarkPreview = preview?.id === undefined ? preview?.mark : undefined;
    const { width, height } = image;
    const { radius, strokeWidth, haloWidth, fontSize } = getMarkerMetrics(width, height);
    const previewStroke = getStrokeMetrics(width, height, strokeWeight);

    useLayoutEffect(() => {
        zoomCallback.current = onZoomChange;
    }, [onZoomChange]);

    const applyCamera = useCallback(
        (next: Camera) => {
            const bounded = keepImageReachable(next, sizeRef.current, { width, height });
            cameraRef.current = bounded;
            setCamera(bounded);
            zoomCallback.current(Number((bounded.scale * 100).toFixed(2)));
        },
        [width, height],
    );

    const fit = useCallback(() => {
        isFitted.current = true;
        applyCamera(fittedCamera(sizeRef.current, { width, height }));
    }, [applyCamera, width, height]);

    /** Preserve the image pixel under the anchor when zooming by wheel, pinch, or a toolbar control. */
    const placeAnchor = useCallback(
        (source: Point, screen: Point, requestedScale: number) => {
            if (!Number.isFinite(requestedScale) || requestedScale <= 0) return;
            const fitScale = fittedCamera(sizeRef.current, { width, height }).scale;
            const scale = clamp(requestedScale, Math.min(0.025, fitScale), 32);
            isFitted.current = false;
            applyCamera({ x: screen.x - source.x * scale, y: screen.y - source.y * scale, scale });
        },
        [width, height, applyCamera],
    );

    const zoomAt = useCallback(
        (scale: number, anchor?: Point) => {
            const { width: w, height: h } = sizeRef.current;
            const screen = anchor ?? { x: w / 2, y: h / 2 };
            placeAnchor(imagePoint(screen, cameraRef.current), screen, scale);
        },
        [placeAnchor],
    );

    useImperativeHandle(
        ref,
        () => ({
            fit,
            zoomBy: (factor) => zoomAt(cameraRef.current.scale * factor),
            setZoom: (percent) => zoomAt(percent / 100),
            focusMark: (id) => {
                const entry = annotations.find((annotation) => annotation.id === id);
                if (!entry) return;
                const box = markBounds(entry.mark);
                if (!Number.isFinite(box.left)) return;
                const view = sizeRef.current;
                const current = cameraRef.current;
                const pad = Math.min(36, Math.min(view.width, view.height) / 5);
                const hasRoom =
                    current.x + box.left * current.scale >= pad &&
                    current.x + box.right * current.scale <= view.width - pad &&
                    current.y + box.top * current.scale >= pad &&
                    current.y + box.bottom * current.scale <= view.height - pad;
                if (hasRoom) return;
                const scale = Math.min(
                    current.scale,
                    (view.width - 2 * pad) / Math.max(1, box.right - box.left),
                    (view.height - 2 * pad) / Math.max(1, box.bottom - box.top),
                );
                placeAnchor(
                    { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 },
                    { x: view.width / 2, y: view.height / 2 },
                    scale,
                );
            },
        }),
        [annotations, fit, placeAnchor, zoomAt],
    );

    useLayoutEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const measure = () => ({ width: stage.clientWidth, height: stage.clientHeight });
        sizeRef.current = measure();
        pointers.current.clear();
        gesture.current = null;
        setPreview(null);
        setIsDragging(false);
        fit();
        const observer = new ResizeObserver(() => {
            const previous = sizeRef.current;
            const next = measure();
            if (previous.width === next.width && previous.height === next.height) return;
            sizeRef.current = next;
            if (isFitted.current) {
                fit();
                return;
            }
            const current = cameraRef.current;
            applyCamera({
                ...current,
                x: current.x + (next.width - previous.width) / 2,
                y: current.y + (next.height - previous.height) / 2,
            });
        });
        observer.observe(stage);
        return () => observer.disconnect();
    }, [image.src, fit, applyCamera]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const wheel = (event: WheelEvent) => {
            event.preventDefault();
            if (gesture.current) return;
            const bounds = stage.getBoundingClientRect();
            const pxPerUnit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
            const delta = clamp(event.deltaY * pxPerUnit, -300, 300);
            zoomAt(cameraRef.current.scale * Math.exp(-delta * 0.0028), {
                x: event.clientX - bounds.left,
                y: event.clientY - bounds.top,
            });
        };
        stage.addEventListener("wheel", wheel, { passive: false });
        return () => stage.removeEventListener("wheel", wheel);
    }, [zoomAt]);

    useEffect(() => {
        const spaceDown = (event: globalThis.KeyboardEvent) => {
            if (event.code !== "Space" || event.ctrlKey || event.metaKey || event.altKey) return;
            const target = event.target;
            if (!(target instanceof Element)) return;
            if (target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), dialog, [role="dialog"], [aria-modal="true"]')) return;
            const isCanvasTarget = target === document.body || stageRef.current?.contains(target);
            const isButtonTarget = target.closest('button, [role="button"]');
            if (!isCanvasTarget && !isButtonTarget) return;
            // A toolbar button keeps its native Space activation. A subsequent pointer drag may still pan the canvas.
            if (isCanvasTarget) event.preventDefault();
            spaceHeld.current = true;
            setSpaceActive(true);
        };
        const clearSpace = () => {
            spaceHeld.current = false;
            setSpaceActive(false);
        };
        const spaceUp = (event: globalThis.KeyboardEvent) => {
            if (event.code === "Space") clearSpace();
        };
        window.addEventListener("keydown", spaceDown);
        window.addEventListener("keyup", spaceUp);
        window.addEventListener("blur", clearSpace);
        return () => {
            window.removeEventListener("keydown", spaceDown);
            window.removeEventListener("keyup", spaceUp);
            window.removeEventListener("blur", clearSpace);
        };
    }, []);

    function localPoint(clientX: number, clientY: number): Point {
        const bounds = stageRef.current!.getBoundingClientRect();
        return { x: clientX - bounds.left, y: clientY - bounds.top };
    }

    function begin(event: PointerEvent<HTMLDivElement>) {
        if (event.button !== 0 && event.button !== 1) return;
        const point = localPoint(event.clientX, event.clientY);
        const stage = event.currentTarget;
        stage.focus({ preventScroll: true });
        stage.setPointerCapture(event.pointerId);
        event.preventDefault();
        pointers.current.set(event.pointerId, point);
        if (pointers.current.size > 1) {
            if (pointers.current.size > 2) return;
            const [first, second] = pointers.current.values();
            gesture.current = {
                type: "pinch",
                initialDistance: Math.max(1, distance(first, second)),
                scale: cameraRef.current.scale,
                anchor: imagePoint(midpoint(first, second), cameraRef.current),
            };
            setPreview(null);
            setIsDragging(true);
            return;
        }
        if (tool === "pan" || event.button === 1 || spaceHeld.current) {
            gesture.current = { type: "pan", start: point, origin: cameraRef.current };
            setIsDragging(true);
            return;
        }
        if (tool === "select") {
            const target = event.target instanceof Element ? event.target.closest("[data-mark-id]") : null;
            const id = target ? Number(target.getAttribute("data-mark-id")) : null;
            const entry = onMove && id !== null ? annotations.find((annotation) => annotation.id === id) : undefined;
            if (entry) {
                gesture.current = {
                    type: "move",
                    id: entry.id,
                    originalMark: entry.mark,
                    bounds: markBounds(entry.mark),
                    sourceAnchor: imagePoint(point, cameraRef.current),
                    start: point,
                    dragging: false,
                };
                return;
            }
            gesture.current = { type: "select", start: point, origin: cameraRef.current, id };
            return;
        }
        const source = imagePoint(point, cameraRef.current);
        if (source.x < 0 || source.y < 0 || source.x > width || source.y > height) return;
        const mark: Mark =
            tool === "rect"
                ? { type: "rect", start: source, end: source }
                : tool === "draw"
                  ? { type: "freehand", points: [source] }
                  : { type: "pin", point: source };
        gesture.current = { type: "mark", start: point, mark };
        setPreview({ mark });
    }

    function extend(mark: Mark, point: Point): Mark {
        const source = imagePoint(point, cameraRef.current);
        const end = { x: clamp(source.x, 0, width), y: clamp(source.y, 0, height) };
        if (mark.type === "pin") return { type: "pin", point: end };
        if (mark.type === "rect") return { ...mark, end };
        const last = mark.points[mark.points.length - 1];
        if (distance(end, last) * cameraRef.current.scale < 0.75) return mark;
        return { type: "freehand", points: [...mark.points, end] };
    }

    function move(event: PointerEvent<HTMLDivElement>) {
        if (!pointers.current.has(event.pointerId)) return;
        const point = localPoint(event.clientX, event.clientY);
        pointers.current.set(event.pointerId, point);
        const active = gesture.current;
        if (!active) return;
        if (active.type === "pinch") {
            const [a, b] = pointers.current.values();
            if (a && b) placeAnchor(active.anchor, midpoint(a, b), active.scale * distance(a, b) / active.initialDistance);
            return;
        }
        if (active.type === "move") {
            if (!active.dragging && distance(active.start, point) < 4) return;
            active.dragging = true;
            setIsDragging(true);
            const mark = translatedMark(active, imagePoint(point, cameraRef.current), image);
            setPreview({ id: active.id, mark });
            return;
        }
        if (active.type === "select" && distance(active.start, point) < 4) return;
        if (active.type === "pan" || active.type === "select") {
            gesture.current = { ...active, type: "pan" };
            isFitted.current = false;
            setIsDragging(true);
            applyCamera({
                ...active.origin,
                x: active.origin.x + point.x - active.start.x,
                y: active.origin.y + point.y - active.start.y,
            });
            return;
        }
        const nextMark = extend(active.mark, point);
        gesture.current = { ...active, mark: nextMark };
        setPreview({ mark: nextMark });
    }

    function finish(event: PointerEvent<HTMLDivElement>, commit: boolean) {
        if (!pointers.current.delete(event.pointerId)) return;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        const active = gesture.current;
        const remaining = [...pointers.current.values()];
        if (remaining.length > 1) {
            const [a, b] = remaining;
            gesture.current = {
                type: "pinch",
                initialDistance: Math.max(1, distance(a, b)),
                scale: cameraRef.current.scale,
                anchor: imagePoint(midpoint(a, b), cameraRef.current),
            };
            return;
        }
        gesture.current = remaining.length ? { type: "pan", origin: cameraRef.current, start: remaining[0] } : null;
        setIsDragging(remaining.length > 0);
        setPreview(null);
        if (!commit || remaining.length) return;
        if (active?.type === "move") {
            const point = localPoint(event.clientX, event.clientY);
            if (active.dragging || distance(active.start, point) >= 4) {
                const mark = translatedMark(active, imagePoint(point, cameraRef.current), image);
                if (mark !== active.originalMark) onMove?.(active.id, mark);
            }
            onSelect(active.id);
            return;
        }
        if (active?.type === "select") onSelect(active.id);
        if (active?.type !== "mark") return;
        const finalMark = extend(active.mark, localPoint(event.clientX, event.clientY));
        if (finalMark.type === "freehand" && finalMark.points.length < 2) return;
        if (finalMark.type === "rect") {
            const dx = Math.abs(finalMark.start.x - finalMark.end.x) * cameraRef.current.scale;
            const dy = Math.abs(finalMark.start.y - finalMark.end.y) * cameraRef.current.scale;
            if (dx < 1 || dy < 1) return;
        }
        onCreate(finalMark);
    }

    function keyboard(event: KeyboardEvent<HTMLDivElement>) {
        if (event.key === "Escape") {
            gesture.current = null;
            pointers.current.clear();
            setPreview(null);
            setIsDragging(false);
            return;
        }
        if (event.ctrlKey || event.metaKey || event.altKey || gesture.current) return;
        const step = event.shiftKey ? 100 : 28;
        const offset: Record<string, Point> = {
            ArrowLeft: { x: step, y: 0 },
            ArrowRight: { x: -step, y: 0 },
            ArrowUp: { x: 0, y: step },
            ArrowDown: { x: 0, y: -step },
        };
        const shift = offset[event.key];
        if (!shift) return;
        event.preventDefault();
        const current = cameraRef.current;
        isFitted.current = false;
        applyCamera({ ...current, x: current.x + shift.x, y: current.y + shift.y });
    }

    return (
        <div
            ref={stageRef}
            className="annotation-viewport"
            data-movable={onMove ? "true" : undefined}
            data-cursor={isDragging ? "grabbing" : spaceActive || tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair"}
            role="region"
            aria-label="Image annotation canvas"
            tabIndex={0}
            onKeyDown={keyboard}
            onPointerDown={begin}
            onPointerMove={move}
            onPointerUp={(event) => finish(event, true)}
            onPointerCancel={(event) => finish(event, false)}
            onLostPointerCapture={(event) => finish(event, false)}
            onAuxClick={(event) => event.preventDefault()}
        >
            <div
                className="annotation-artboard"
                style={{
                    width,
                    height,
                    transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
                }}
            >
                <img src={image.src} alt={image.name} draggable={false} />
                <svg className="annotation-layer" viewBox={`0 0 ${width} ${height}`} width={width} height={height}>
                    {/* Draw geometry first so a later stroke or region cannot cover an earlier number. */}
                    {annotations.map(({ id, mark: originalMark, color: ink, strokeWeight: weight }) => {
                        const mark = preview?.id === id ? preview.mark : originalMark;
                        const center = getBadgePosition(mark, width, height);
                        return <g key={id} data-mark-id={id}>
                            <Shape mark={mark} color={ink} {...getStrokeMetrics(width, height, weight)} />
                            {mark.type === "pin" && <PinLeader point={mark.point} center={center} color={ink} strokeWidth={strokeWidth} haloWidth={haloWidth} />}
                        </g>;
                    })}
                    {newMarkPreview && (
                        <g pointerEvents="none">
                            <Shape mark={newMarkPreview} color={color} {...previewStroke} />
                            {newMarkPreview.type === "pin" && <PinLeader point={newMarkPreview.point} center={getBadgePosition(newMarkPreview, width, height)} color={color} strokeWidth={strokeWidth} haloWidth={haloWidth} />}
                        </g>
                    )}
                    {annotations.map(({ id, mark: originalMark, color: ink, comment }) => {
                        const mark = preview?.id === id ? preview.mark : originalMark;
                        const center = getBadgePosition(mark, width, height);
                        const isSelected = id === (preview?.id ?? selectedId);
                        return (
                            <g
                                key={id}
                                data-mark-id={id}
                                role="button"
                                tabIndex={0}
                                aria-label={`Annotation ${id}: ${comment || mark.type}`}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter" || event.key === " ") {
                                        event.preventDefault();
                                        event.stopPropagation();
                                        onSelect(id);
                                    }
                                }}
                            >
                                <g className="marker-selection-ring" data-selected={isSelected ? 'true' : 'false'} pointerEvents="none">
                                    <circle cx={center.x} cy={center.y} r={radius + haloWidth * 3} fill="none" stroke="#ffffff" strokeWidth={haloWidth * 1.5} />
                                    <circle cx={center.x} cy={center.y} r={radius + haloWidth * 3} fill="none" stroke="#000000" strokeWidth={haloWidth * 1.5} strokeDasharray={`${haloWidth * 3} ${haloWidth * 3}`} />
                                </g>
                                <Badge center={center} color={ink} radius={radius} haloWidth={haloWidth} />
                                <text
                                    x={center.x}
                                    y={center.y}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontFamily="Arial, Helvetica, sans-serif"
                                    fontWeight={700}
                                    fontSize={Math.min(fontSize, radius * 2.45 / String(id).length)}
                                    fill={badgeTextColor(ink)}
                                    pointerEvents="none"
                                >
                                    {id}
                                </text>
                            </g>
                        );
                    })}
                    {newMarkPreview?.type === "pin" && <g pointerEvents="none">
                        <Badge center={getBadgePosition(newMarkPreview, width, height)} color={color} radius={radius} haloWidth={haloWidth} />
                    </g>}
                </svg>
            </div>
        </div>
    );
});
