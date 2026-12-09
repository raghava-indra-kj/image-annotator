import { useCallback, useEffect, useReducer, useRef, useState, type DragEvent, type RefObject } from 'react';
import { Viewport, type Tool, type ViewportHandle } from '../editor/Viewport';
import { copyImage, copyNotes, makePrompt, renderAnnotatedPng } from '../editor/export';
import type { Change } from '../editor/history';
import { emptyHistory, newDocument, reduceLibrary, saveLibrary, snapshotLibrary, startLibrary, type LibraryDocument, type LibrarySnapshot, type LibraryState } from '../editor/library';
import { badgeTextColor, defaultStrokeWeight, resolveStrokeWeight, type Annotation, type Mark, type StrokeWeight } from '../editor/model';
import { ColorPalette } from './ColorPalette';
import { StrokeSample, StrokeWeightPicker } from './StrokeWeightPicker';
import { palette, readImage } from '../editor/workspace';
import { ImageLibrary } from './ImageLibrary';
import { Input } from '@heroui/react';
import { Button, Dialog } from './Controls';
import { Icon, type IconName } from './Icon';
import { kindInfo, NoteEditor } from './NoteEditor';

const tools: { id: Tool; icon: IconName; label: string; key: string }[] = [
    { id: 'select', icon: 'mouse-pointer-2', label: 'Select', key: 'V' },
    { id: 'pan', icon: 'hand', label: 'Pan', key: 'H' },
    { id: 'pin', icon: 'map-pin', label: 'Pin', key: 'P' },
    { id: 'rect', icon: 'square-dashed', label: 'Region', key: 'R' },
    { id: 'draw', icon: 'highlighter', label: 'Draw', key: 'D' },
];
type Action = 'image' | 'notes';
type CopyError = { action: Action; preview?: string; text?: string; message?: string };

function ZoomControl({ zoom, viewport }: { zoom: number; viewport: RefObject<ViewportHandle | null> }) {
    const [editing, setEditing] = useState(false);
    const [field, setField] = useState('');
    return <div className="zoom-controls">
        <Button icon="minus" iconSize={15} aria-label="Zoom out" title="Zoom out (−)" onClick={() => viewport.current?.zoomBy(1 / 1.25)} />
        <label className="zoom-level">
            <input aria-label="Zoom percentage" data-tooltip="Type a zoom percentage" type="text" inputMode="decimal" value={editing ? field : Number(zoom.toFixed(2))}
                onFocus={event => { setField(String(Number(zoom.toFixed(2)))); setEditing(true); event.currentTarget.select(); }}
                onChange={event => setField(event.target.value)} onBlur={event => {
                    const number = Number(event.currentTarget.value);
                    if (Number.isFinite(number) && number > 0) viewport.current?.setZoom(number);
                    setEditing(false);
                }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} />
            <span>%</span>
        </label>
        <Button icon="plus" iconSize={15} aria-label="Zoom in" title="Zoom in (+)" onClick={() => viewport.current?.zoomBy(1.25)} />
        <span className="sep"></span>
        <Button icon="maximize" iconSize={15} aria-label="Fit image to view" title="Fit image to view (F)" onClick={() => viewport.current?.fit()}>Fit</Button>
    </div>;
}

export function App({ initial, storageError }: { initial: LibrarySnapshot; storageError: boolean }) {
    const [library, libraryDispatch] = useReducer(reduceLibrary, initial, startLibrary);
    const state = library.documents.find(doc => doc.id === library.activeId)?.history ?? emptyHistory;
    function dispatch(action: Change) { libraryDispatch({ type: 'edit', action }); }
    const { current } = state;
    const { image, annotations } = current;
    const [tool, setTool] = useState<Tool>('select');
    const [selected, setSelected] = useState<number | null>(null);
    const [draft, setDraft] = useState<Annotation | null>(null);
    const [showHelp, setShowHelp] = useState(false);
    const [zoom, setZoom] = useState(100);
    const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
    const [remove, setRemove] = useState<{ id: string; name: string } | null>(null);
    const [notice, setNotice] = useState(storageError ? 'Local images could not be restored. Storage is unavailable for this session.' : '');
    const [copyError, setCopyError] = useState<CopyError | null>(null);
    const [busy, setBusy] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1000);
    const [libraryExpanded, setLibraryExpanded] = useState(() => window.innerWidth >= 1000);
    const [importing, setImporting] = useState(false);
    const [chosenColor, setChosenColor] = useState<string | null>(null);
    const [paletteOpen, setPaletteOpen] = useState(false);
    const paletteRoot = useRef<HTMLDivElement>(null);
    const [chosenWeight, setChosenWeight] = useState<StrokeWeight>(defaultStrokeWeight);
    const [weightOpen, setWeightOpen] = useState(false);
    const weightRoot = useRef<HTMLDivElement>(null);
    const viewport = useRef<ViewportHandle>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const dragDepth = useRef(0);
    const importQueue = useRef<Promise<void>>(Promise.resolve());
    const pendingImports = useRef(0);
    const busyRef = useRef(false);
    const persisted = useRef<LibrarySnapshot | undefined>(undefined);
    const lastQueued = useRef<LibraryState | null>(null);
    const saveQueue = useRef<Promise<void>>(Promise.resolve());
    const persistenceWarningShown = useRef(false);
    const hasImage = Boolean(image.src);
    const selectedEntry = annotations.find(entry => entry.id === selected);
    const nextColor = chosenColor ?? palette[(current.nextId - 1) % palette.length];
    const currentColor = tool === 'select' && selectedEntry ? selectedEntry.color : nextColor;
    const selectedStroke = tool === 'select' && selectedEntry && selectedEntry.mark.type !== 'pin' ? selectedEntry : undefined;
    const currentWeight = selectedStroke ? resolveStrokeWeight(selectedStroke.strokeWeight) : chosenWeight;
    const canSetWeight = hasImage && (tool !== 'select' || !selectedEntry || selectedEntry.mark.type !== 'pin');
    const notify = useCallback((message: string) => setNotice(message), []);
    const isModal = Boolean(draft || rename || remove || showHelp || copyError);
    const modalRef = useRef(isModal);
    useEffect(() => { modalRef.current = isModal; }, [isModal]);

    useEffect(() => {
        const query = window.matchMedia('(max-width: 999px)');
        const onChange = (event: MediaQueryListEvent) => {
            if (event.matches) { setLibraryExpanded(false); setInspectorOpen(false); setPaletteOpen(false); setWeightOpen(false); }
        };
        query.addEventListener('change', onChange);
        return () => query.removeEventListener('change', onChange);
    }, []);

    useEffect(() => {
        // Serialize writes. A failed restore must not overwrite the previous database.
        if (storageError || lastQueued.current === library) return;
        lastQueued.current = library;
        const snapshot = snapshotLibrary(library);
        saveQueue.current = saveQueue.current.then(async () => {
            try {
                await saveLibrary(snapshot, persisted.current);
                persisted.current = snapshot;
                persistenceWarningShown.current = false;
            } catch {
                if (persistenceWarningShown.current) return;
                persistenceWarningShown.current = true;
                notify('Image library could not be saved. Local storage may be full or disabled.');
            }
        });
    }, [library, notify, storageError]);

    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(''), 4000);
        return () => clearTimeout(timer);
    }, [notice]);

    useEffect(() => {
        const preview = copyError?.preview;
        return () => { if (preview) URL.revokeObjectURL(preview); };
    }, [copyError]);

    useEffect(() => {
        if (!paletteOpen) return;
        function closeOutside(event: PointerEvent) {
            if (!paletteRoot.current?.contains(event.target as Node)) setPaletteOpen(false);
        }
        function escape(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setPaletteOpen(false);
                paletteRoot.current?.querySelector<HTMLButtonElement>('button')?.focus();
            }
        }
        document.addEventListener('pointerdown', closeOutside);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', escape); };
    }, [paletteOpen]);

    useEffect(() => {
        if (!weightOpen) return;
        function closeOutside(event: PointerEvent) {
            if (!weightRoot.current?.contains(event.target as Node)) setWeightOpen(false);
        }
        function escape(event: KeyboardEvent) {
            if (event.key === 'Escape') {
                setWeightOpen(false);
                weightRoot.current?.querySelector<HTMLButtonElement>('button')?.focus();
            }
        }
        document.addEventListener('pointerdown', closeOutside);
        document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', closeOutside); document.removeEventListener('keydown', escape); };
    }, [weightOpen]);

    function resetEditor(nextTool: Tool = 'select') {
        setSelected(null); setDraft(null); setTool(nextTool);
        setChosenColor(null); setPaletteOpen(false); setWeightOpen(false);
    }

    function selectImage(id: string | null) {
        if (id !== library.activeId) {
            resetEditor();
            libraryDispatch({ type: 'select', id });
        }
        if (window.innerWidth < 1000) setLibraryExpanded(false);
    }

    function toggleLibrary() {
        setLibraryExpanded(value => !value);
        if (!libraryExpanded && window.innerWidth < 1000) setInspectorOpen(false);
    }

    function toggleInspector() {
        setInspectorOpen(value => !value);
        if (!inspectorOpen && window.innerWidth < 1000) setLibraryExpanded(false);
    }

    /** Add images rather than replacing existing work. Multi-file batches keep their selection order. */
    function openFiles(files: File[]) {
        if (!files.length) return;
        pendingImports.current++;
        setImporting(true);
        importQueue.current = importQueue.current.then(async () => {
            const documents: LibraryDocument[] = [];
            const failures: string[] = [];
            for (const file of files) {
                try { documents.push(newDocument(await readImage(file))); }
                catch (error) { failures.push(error instanceof Error ? error.message : 'Unable to open this image.'); }
            }
            if (documents.length) {
                // An asynchronous import must not discard a comment currently being edited.
                const activate = !modalRef.current;
                if (activate) resetEditor('pin');
                libraryDispatch({ type: 'add', documents, activate });
                if (activate && window.innerWidth < 1000) setLibraryExpanded(false);
                if (!activate) notify('Images added to the library.');
            }
            if (failures.length) notify(failures.length === 1 ? failures[0] : `${failures.length} files could not be opened as images.`);
        }).finally(() => {
            pendingImports.current--;
            if (!pendingImports.current) setImporting(false);
        });
    }

    useEffect(() => {
        function paste(event: ClipboardEvent) {
            if (isModal || (event.target instanceof HTMLElement && event.target.closest('input, textarea, [contenteditable="true"]'))) return;
            const files = Array.from(event.clipboardData?.items ?? []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter((file): file is File => file !== null);
            if (files.length) { event.preventDefault(); openFiles(files); }
        }
        window.addEventListener('paste', paste);
        return () => window.removeEventListener('paste', paste);
    });

    function selectMark(id: number | null) {
        setSelected(id);
        if (id !== null) requestAnimationFrame(() => {
            const panel = document.querySelector<HTMLElement>('.note-list');
            const card = document.getElementById('note-' + id);
            if (!panel || !card) return;
            card.scrollIntoView({ block: 'nearest' });
        });
    }

    function makeDraft(mark: Mark) {
        const entry: Annotation = { id: current.nextId, mark, comment: '', color: nextColor, ...(mark.type !== 'pin' ? { strokeWeight: chosenWeight } : {}) };
        setDraft(entry);
    }

    /** Copy one format at a time. Show a manual-copy fallback only if the browser blocks access. */
    async function execute(action: Action) {
        if (busyRef.current || !hasImage || (action === 'notes' && !annotations.length)) return;
        busyRef.current = true;
        setBusy(true);
        try {
            if (action === 'image') {
                await copyImage(image, annotations);
                notify('Image copied.');
            } else {
                await copyNotes(annotations);
                notify('Prompt copied.');
            }
        } catch {
            if (action === 'notes') {
                setCopyError({ action, text: makePrompt(annotations) });
            } else {
                try {
                    const preview = URL.createObjectURL(await renderAnnotatedPng(image, annotations));
                    setCopyError({ action, preview });
                } catch (error) {
                    setCopyError({ action, message: error instanceof Error ? error.message : 'Unable to prepare this image.' });
                }
            }
        } finally {
            busyRef.current = false;
            setBusy(false);
        }
    }

    useEffect(() => {
        function shortcut(event: KeyboardEvent) {
            if (isModal || paletteOpen || weightOpen || event.defaultPrevented || event.altKey || (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
            const key = event.key.toLowerCase();
            if (event.ctrlKey || event.metaKey) {
                if (key === 'z' || key === 'y') {
                    event.preventDefault(); dispatch({ type: key === 'y' || event.shiftKey ? 'redo' : 'undo' });
                }
                return;
            }
            const match = tools.find(item => item.key.toLowerCase() === key);
            if (match) setTool(match.id);
            else if (key === 'f') viewport.current?.fit();
            else if (key === '+' || key === '=') viewport.current?.zoomBy(1.25);
            else if (key === '-') viewport.current?.zoomBy(1 / 1.25);
            else if (key === '?') setShowHelp(true);
            else if (key === 'n') toggleInspector();
            else if (key === 'b') toggleLibrary();
            else if (key === 'escape') { setSelected(null); setTool('select'); }
            else return;
            event.preventDefault();
        }
        window.addEventListener('keydown', shortcut);
        return () => window.removeEventListener('keydown', shortcut);
    }, [isModal, paletteOpen, weightOpen, inspectorOpen, libraryExpanded]);

    function onFileDrag(event: DragEvent, entering: boolean) {
        if (!event.dataTransfer.types.includes('Files') || isModal) return;
        event.preventDefault();
        dragDepth.current = Math.max(0, dragDepth.current + (entering ? 1 : -1));
        setDragging(dragDepth.current > 0);
    }

    function editEntry(entry: Annotation) { setSelected(entry.id); viewport.current?.focusMark(entry.id); setDraft(entry);
    }

    const draftIsNew = Boolean(draft && !annotations.some(entry => entry.id === draft.id));
    const visibleEntries = draftIsNew && draft ? [...annotations, draft] : annotations;

    return <div className="app-shell" onDragEnter={event => onFileDrag(event, true)} onDragLeave={event => onFileDrag(event, false)}
        onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
        onDrop={event => { event.preventDefault(); setDragging(false); dragDepth.current = 0; if (!isModal) openFiles(Array.from(event.dataTransfer.files)); }}>
        <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp,image/tiff,image/x-icon" className="sr-only" tabIndex={-1} aria-label="Open image file" ref={fileInput}
            onChange={event => { openFiles(Array.from(event.target.files ?? [])); event.target.value = ''; }} />
        <div className="workspace-controls floating" role="toolbar" aria-label="Workspace controls">
            <Button icon="panel-left" className={libraryExpanded ? 'active-control' : ''} aria-label={libraryExpanded ? 'Collapse image library' : 'Expand image library'} aria-expanded={libraryExpanded} title={libraryExpanded ? 'Collapse image library (B)' : 'Expand image library (B)'} onClick={toggleLibrary} />
            <Button icon="panel-right" className={inspectorOpen ? 'active-control' : ''} aria-label="Toggle annotations panel" aria-pressed={inspectorOpen} title={inspectorOpen ? 'Hide annotations (N)' : 'Show annotations (N)'} onClick={toggleInspector} />
            <Button icon="keyboard" title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" onClick={() => setShowHelp(true)} />
            {hasImage && <><span className="top-divider" /><ZoomControl zoom={zoom} viewport={viewport} /></>}
        </div>
        <main className={'workspace-grid' + (inspectorOpen ? ' with-inspector' : '') + (libraryExpanded ? ' with-library' : '')}>
            <ImageLibrary library={library} expanded={libraryExpanded} onAdd={() => { if (library.activeId === null) fileInput.current?.click(); else selectImage(null); }} onSelect={selectImage}
                onRename={(id, name) => setRename({ id, name })} onRemove={(id, name) => setRemove({ id, name })} />
            <section className="canvas-panel" aria-label="Image canvas">
                <div className="image-stage">{hasImage ? <Viewport key={library.activeId} ref={viewport} image={image} annotations={visibleEntries} selectedId={draft?.id ?? selected}
                    tool={tool} color={nextColor} strokeWeight={chosenWeight} onCreate={makeDraft} onSelect={selectMark} onZoomChange={setZoom}
                    onMove={(id, mark) => { const entry = annotations.find(item => item.id === id); if (entry) dispatch({ type: 'save', entry: { ...entry, mark } }); }} />
                    : <div className="empty-canvas"><div className="import-card"><span className="import-icon"><Icon name="image" size={29} /></span><h2>Drag and drop images here</h2><p>or paste an image with <kbd>Ctrl</kbd> + <kbd>V</kbd><span className="mac-hint"> / <kbd>⌘</kbd> + <kbd>V</kbd></span></p>
                        <Button variant="primary" icon="folder-open" disabled={importing} onClick={() => fileInput.current?.click()}>{importing ? 'Opening images…' : 'Choose files'}</Button></div></div>}</div>
                <div className="canvas-docks">
                <div className="canvas-toolbar floating" role="toolbar" aria-label="Drawing tools">
                    <div className="tools">{tools.map(item => <Button key={item.id} icon={item.icon} className={'tool-btn tool-' + item.id + (item.id === tool ? ' active' : '')}
                        aria-label={item.label + ' tool'} aria-pressed={item.id === tool} title={item.label + ' (' + item.key + ')'} disabled={!hasImage} onClick={() => { setTool(item.id); setPaletteOpen(false); setWeightOpen(false); }}><span>{item.label}</span></Button>)}</div>
                    <span className="top-divider" />
                    <div className="palette-wrap" ref={paletteRoot}>
                        <Button className="palette-trigger" aria-label="Marker color" title="Marker color" aria-expanded={paletteOpen} disabled={!hasImage} onClick={() => { setWeightOpen(false); setPaletteOpen(value => !value); }}><span className="color-preview" style={{ background: currentColor }} /><Icon name="chevron-down" size={13} /></Button>
                        {paletteOpen && <div className="palette-popover floating"><div className="palette-head"><strong>{tool === 'select' && selectedEntry ? 'Annotation ' + selectedEntry.id : 'Marker color'}</strong><Button icon="x" aria-label="Close colors" onClick={() => setPaletteOpen(false)} /></div>
                            <ColorPalette color={currentColor} onChange={color => { if (tool === 'select' && selectedEntry) dispatch({ type: 'save', entry: { ...selectedEntry, color } }); else setChosenColor(color); setPaletteOpen(false); }} />
                            <Button className="auto-color" aria-pressed={chosenColor === null} icon={chosenColor === null ? 'check' : 'palette'} onClick={() => { setChosenColor(null); setPaletteOpen(false); }}>Auto color</Button>
                        </div>}
                    </div>
                    <div className="weight-wrap" ref={weightRoot}>
                        <Button className="weight-trigger" aria-label="Line weight" title={'Line weight: ' + currentWeight} aria-expanded={weightOpen} disabled={!canSetWeight}
                            onClick={() => { setPaletteOpen(false); setWeightOpen(value => !value); }}><StrokeSample weight={currentWeight} /><Icon name="chevron-down" size={12} /></Button>
                        {weightOpen && <div className="weight-popover floating"><div className="palette-head"><strong>Line weight</strong><Button icon="x" aria-label="Close line weights" onClick={() => setWeightOpen(false)} /></div>
                            <StrokeWeightPicker weight={currentWeight} onChange={weight => {
                                if (selectedStroke) dispatch({ type: 'save', entry: { ...selectedStroke, strokeWeight: weight } });
                                else setChosenWeight(weight);
                                setWeightOpen(false);
                                weightRoot.current?.querySelector<HTMLButtonElement>('button')?.focus();
                            }} />
                        </div>}
                    </div><span className="top-divider" />
                    <div className="history-tools"><Button icon="undo-2" aria-label="Undo" title="Undo (Ctrl/⌘ Z)" disabled={!state.past.length} onClick={() => dispatch({ type: 'undo' })} /><Button icon="redo-2" aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)" disabled={!state.future.length} onClick={() => dispatch({ type: 'redo' })} /></div>
                </div>
                </div>
            </section>
            {inspectorOpen && <aside className="inspector floating" aria-label="Annotations panel"><div className="inspector-heading"><div className="inline"><h2>Annotations</h2><span className="count">{annotations.length}</span></div></div>
                <div className="note-list">
                    {annotations.map(entry => {
                        const info = kindInfo[entry.mark.type];
                        return <article key={entry.id} id={'note-' + entry.id} className={'note-card' + (selected === entry.id ? ' selected' : '')}>
                            <button type="button" className="note-body" data-tooltip={'Select annotation ' + entry.id} aria-label={'Select annotation ' + entry.id + ', ' + info.name} aria-pressed={selected === entry.id}
                                onClick={() => { setSelected(entry.id); viewport.current?.focusMark(entry.id); }}>
                                <span className="mark-index" style={{ background: entry.color, color: badgeTextColor(entry.color) }}>{entry.id}</span>
                                <span className="note-detail"><span className="note-title"><strong>{info.name}</strong></span><span className="note-comment">{entry.comment}</span>
                                {entry.value !== undefined && <span className="value-chip">Value <b>{entry.value}</b></span>}</span>
                            </button><Button icon="pencil" iconSize={14} className="edit-note" aria-label={'Edit annotation ' + entry.id} title="Edit annotation" onClick={() => editEntry(entry)} />
                        </article>;
                    })}
                    {!annotations.length && <div className="empty-notes">No annotations</div>}
                </div>
                <div className="inspector-copy"><Button variant="primary" icon="image" disabled={busy || !hasImage} onClick={() => void execute('image')}>Copy Annotated Image</Button>
                    <Button variant="secondary" icon="copy" disabled={busy || !annotations.length} onClick={() => void execute('notes')}>Copy Prompt</Button></div>
            </aside>}
        </main>
        {draft && <NoteEditor key={draft.id} entry={draft} isNew={draftIsNew} onClose={() => setDraft(null)}
            onSave={entry => { dispatch({ type: 'save', entry }); setSelected(entry.id); setDraft(null); }}
            onDelete={() => { dispatch({ type: 'delete', id: draft.id }); setSelected(null); setDraft(null); notify('Annotation deleted. Use Undo to restore it.'); }} />}
        {rename && <Dialog title="Rename image" onClose={() => setRename(null)}><form onSubmit={event => { event.preventDefault(); if (!rename.name.trim()) return; libraryDispatch({ type: 'rename', id: rename.id, name: rename.name }); setRename(null); }}>
            <div className="dialog-content"><label className="field">Name<Input autoFocus required value={rename.name} maxLength={160} onFocus={event => event.currentTarget.select()} onChange={event => setRename({ ...rename, name: event.target.value })} /></label></div>
            <div className="dialog-actions"><Button variant="secondary" onClick={() => setRename(null)}>Cancel</Button><Button variant="primary" type="submit" disabled={!rename.name.trim()}>Rename</Button></div></form></Dialog>}
        {remove && <Dialog title="Delete image?" onClose={() => setRemove(null)}><div className="dialog-content"><p>Delete <strong>{remove.name}</strong> and its annotations from this device? This cannot be undone.</p></div>
            <div className="dialog-actions"><Button variant="secondary" onClick={() => setRemove(null)}>Cancel</Button><Button className="danger-button" onClick={() => { if (remove.id === library.activeId) resetEditor(); libraryDispatch({ type: 'remove', id: remove.id }); setRemove(null); }}>Delete</Button></div></Dialog>}
        {showHelp && <Dialog title="Keyboard shortcuts" onClose={() => setShowHelp(false)}><div className="dialog-content shortcuts">{[
            ...tools.map(t => [t.label + ' tool', t.key]), ['Pan temporarily', 'Space + drag'], ['Zoom at pointer', 'Scroll / pinch'], ['Zoom in / out', '+ / −'], ['Fit image to view', 'F'], ['Undo', 'Ctrl/⌘ Z'], ['Redo', 'Ctrl/⌘ Shift Z'], ['Toggle annotations', 'N'], ['Toggle image library', 'B'], ['Paste an image', 'Ctrl/⌘ V'], ['Save a comment', 'Ctrl/⌘ Enter'],
        ].map(([label, key]) => <div key={label}><span>{label}</span><kbd>{key}</kbd></div>)}</div></Dialog>}
        {copyError && <Dialog title="Clipboard unavailable" extraClass="copy-fallback" onClose={() => setCopyError(null)}>
            <div className="dialog-content">
                {copyError.action === 'notes' ? <><p>Select and copy the notes below.</p><textarea aria-label="Annotation notes" readOnly autoFocus value={copyError.text ?? ''} onFocus={event => event.currentTarget.select()} /></>
                    : copyError.preview ? <><p>Right-click (or long-press) the image and choose Copy image, if supported.</p><img className="copy-preview" src={copyError.preview} alt="Numbered annotated image" /></>
                    : <p>{copyError.message}</p>}
            </div>
            <div className="dialog-actions"><Button variant="secondary" onClick={() => setCopyError(null)}>Close</Button></div>
        </Dialog>}
        {dragging && <div className="drop-overlay"><Icon name="upload" size={32} /><strong>Drop images to add them</strong></div>}
        {notice && <div role="status" className="toast">{notice}<Button icon="x" iconSize={13} aria-label="Dismiss notification" onClick={() => setNotice('')} /></div>}
    </div>;
}
