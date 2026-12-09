import { reduceHistory, startHistory, type Change, type History } from './history';
import type { SourceImage } from './model';
import { example, openDatabase, type Workspace } from './workspace';

export interface LibraryDocument { id: string; workspace: Workspace }
export interface LibrarySnapshot { documents: LibraryDocument[]; activeId: string | null }
interface DocumentHistory { id: string; history: History }
export interface LibraryState { documents: DocumentHistory[]; activeId: string | null }
export type LibraryChange =
    | { type: 'add'; documents: LibraryDocument[]; activate?: boolean }
    | { type: 'select'; id: string | null }
    | { type: 'rename'; id: string; name: string }
    | { type: 'remove'; id: string }
    | { type: 'edit'; action: Change };

export const emptyLibrary: LibrarySnapshot = { documents: [], activeId: null };
export const emptyHistory = startHistory(example);

export function newDocument(image: SourceImage): LibraryDocument {
    const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    return { id, workspace: { image, annotations: [], nextId: 1, edited: true } };
}

export function startLibrary(snapshot: LibrarySnapshot): LibraryState {
    return { activeId: snapshot.activeId, documents: snapshot.documents.map(({ id, workspace }) => ({ id, history: startHistory(workspace) })) };
}

/** Undo and redo are isolated to the currently selected image. */
export function reduceLibrary(state: LibraryState, action: LibraryChange): LibraryState {
    switch (action.type) {
        case 'add':
            if (!action.documents.length) return state;
            return { documents: [...state.documents, ...action.documents.map(({ id, workspace }) => ({ id, history: startHistory(workspace) }))], activeId: action.activate === false ? state.activeId : action.documents.at(-1)!.id };
        case 'select':
            if (action.id === state.activeId || (action.id !== null && !state.documents.some(doc => doc.id === action.id))) return state;
            return { ...state, activeId: action.id };
        case 'rename': {
            const name = action.name.trim();
            if (!name) return state;
            return { ...state, documents: state.documents.map(doc => doc.id !== action.id ? doc : {
                ...doc, history: { ...doc.history, current: { ...doc.history.current, image: { ...doc.history.current.image, name } } },
            }) };
        }
        case 'remove': {
            const index = state.documents.findIndex(doc => doc.id === action.id);
            if (index < 0) return state;
            const documents = state.documents.filter(doc => doc.id !== action.id);
            return { documents, activeId: state.activeId !== action.id ? state.activeId : documents[Math.min(index, documents.length - 1)]?.id ?? null };
        }
        case 'edit': {
            const doc = state.documents.find(item => item.id === state.activeId);
            if (!doc) return state;
            const history = reduceHistory(doc.history, action.action);
            if (history === doc.history) return state;
            return { ...state, documents: state.documents.map(item => item.id === doc.id ? { ...item, history } : item) };
        }
    }
}

export function snapshotLibrary(state: LibraryState): LibrarySnapshot {
    return { activeId: state.activeId, documents: state.documents.map(({ id, history }) => ({ id, workspace: history.current })) };
}

const META = 'library-v1';
const recordKey = (id: string) => `image:${id}`;
interface LibraryMetadata { ids: string[]; activeId: string | null }

function getRecord<T>(db: IDBDatabase, key: string): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
        const request = db.transaction('workspace').objectStore('workspace').get(key);
        request.onsuccess = () => resolve(request.result as T | undefined);
        request.onerror = () => reject(request.error);
    });
}

function validWorkspace(value: Workspace | undefined): value is Workspace {
    return Boolean(value?.image?.src && Array.isArray(value.annotations) && Number.isFinite(value.nextId));
}

/** Read the library, or migrate the single-image workspace used in v2/v3. */
export async function restoreLibrary(): Promise<LibrarySnapshot> {
    const db = await openDatabase();
    const metadata = await getRecord<LibraryMetadata>(db, META);
    if (!metadata) {
        const legacy = await getRecord<Workspace>(db, 'current');
        if (!validWorkspace(legacy)) return emptyLibrary;
        const { id } = newDocument(legacy.image);
        return { documents: [{ id, workspace: legacy }], activeId: id };
    }
    if (!Array.isArray(metadata.ids)) throw new Error('Image library metadata is invalid.');
    const records = await Promise.all(metadata.ids.map(id => getRecord<Workspace>(db, recordKey(id))));
    if (records.some(record => !validWorkspace(record))) throw new Error('One or more saved images could not be read.');
    const documents = metadata.ids.map((id, index) => ({ id, workspace: records[index]! }));
    return { documents, activeId: metadata.activeId === null || documents.some(doc => doc.id === metadata.activeId) ? metadata.activeId : documents[0]?.id ?? null };
}

/** One atomic transaction updates the index and changed records, without rewriting unrelated images. */
export async function saveLibrary(snapshot: LibrarySnapshot, previous?: LibrarySnapshot): Promise<void> {
    const db = await openDatabase();
    const before = new Map(previous?.documents.map(doc => [doc.id, doc.workspace]));
    const ids = snapshot.documents.map(doc => doc.id);
    const live = new Set(ids);
    return new Promise((resolve, reject) => {
        const transaction = db.transaction('workspace', 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(transaction.error ?? new Error('Local storage write was interrupted.'));
        const store = transaction.objectStore('workspace');
        for (const { id, workspace } of snapshot.documents) {
            if (before.get(id) !== workspace) store.put(workspace, recordKey(id));
        }
        for (const id of before.keys()) if (!live.has(id)) store.delete(recordKey(id));
        store.put({ ids, activeId: snapshot.activeId } satisfies LibraryMetadata, META);
        // Only remove the old record after the replacement records can commit atomically.
        store.delete('current');
    });
}
