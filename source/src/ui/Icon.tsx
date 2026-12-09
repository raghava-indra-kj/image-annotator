import type { CSSProperties } from 'react';
import {
    Scan, MousePointer2, Hand, MapPin, SquareDashed, Pencil, Undo2, Redo2, Layers2, Image, Upload, Copy,
    ChevronDown, Minus, Plus, Maximize, Keyboard, Check, X, Download, FileText, Package, Move, LockKeyhole,
    Highlighter, FolderOpen, List, Crosshair, PanelRight, Palette, PanelLeft, Trash2,
} from 'lucide-react';

const icons = {
    scan: Scan, 'mouse-pointer-2': MousePointer2, hand: Hand, 'map-pin': MapPin, 'square-dashed': SquareDashed,
    pencil: Pencil, 'undo-2': Undo2, 'redo-2': Redo2, 'layers-2': Layers2, image: Image, upload: Upload,
    copy: Copy, 'chevron-down': ChevronDown, minus: Minus, plus: Plus, maximize: Maximize, keyboard: Keyboard,
    check: Check, x: X, download: Download, 'file-text': FileText, package: Package, move: Move,
    'lock-keyhole': LockKeyhole, highlighter: Highlighter, 'folder-open': FolderOpen, list: List,
    crosshair: Crosshair, 'panel-right': PanelRight, palette: Palette, 'panel-left': PanelLeft, 'trash-2': Trash2,
};
export type IconName = keyof typeof icons;
export function Icon({ name, size = 18, style, className = '' }: { name: IconName; size?: number; style?: CSSProperties; className?: string }) {
    const Glyph = icons[name];
    return <Glyph size={size} strokeWidth={1.8} aria-hidden="true" className={className} style={style} />;
}
