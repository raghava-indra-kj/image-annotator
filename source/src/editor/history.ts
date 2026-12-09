import type { Annotation, SourceImage } from './model';
import type { Workspace } from './workspace';

export type Change =
    | { type: 'replace'; image: SourceImage }
    | { type: 'save'; entry: Annotation }
    | { type: 'delete'; id: number }
    | { type: 'undo' | 'redo' };

export interface History {
    current: Workspace;
    past: Annotation[][];
    future: Annotation[][];
}

export function startHistory(current: Workspace): History {
    return { current, past: [], future: [] };
}

/** Keep stable mark IDs when edits are undone or deleted. Image replacement starts a new history. */
export function reduceHistory(history: History, action: Change): History {
    const { current, past, future } = history;
    if (action.type === 'replace') return startHistory({ image: action.image, annotations: [], nextId: 1, edited: true });
    if (action.type === 'undo' || action.type === 'redo') {
        const undo = action.type === 'undo';
        const stack = undo ? past : future;
        if (!stack.length) return history;
        return {
            current: { ...current, edited: true, annotations: stack[stack.length - 1] },
            past: undo ? past.slice(0, -1) : [...past, current.annotations],
            future: undo ? [...future, current.annotations] : future.slice(0, -1),
        };
    }
    let annotations: Annotation[];
    let nextId = current.nextId;
    if (action.type === 'save') {
        const existing = current.annotations.some(item => item.id === action.entry.id);
        annotations = existing ? current.annotations.map(item => item.id === action.entry.id ? action.entry : item) : [...current.annotations, action.entry];
        nextId = Math.max(nextId, action.entry.id + 1);
    } else if (action.type === 'delete') {
        annotations = current.annotations.filter(item => item.id !== action.id);
    } else {
        return history;
    }
    return { current: { ...current, edited: true, annotations, nextId }, past: [...past.slice(-99), current.annotations], future: [] };
}
