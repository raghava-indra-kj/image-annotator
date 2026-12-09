import type { LibraryState } from '../editor/library';
import { Button } from './Controls';
import { brandLogo } from './brand-logo';

interface Props {
    library: LibraryState;
    expanded: boolean;
    onAdd: () => void;
    onSelect: (id: string) => void;
    onRename: (id: string, name: string) => void;
    onRemove: (id: string, name: string) => void;
}

/** The same library is available as a narrow thumbnail rail or an expanded sidebar. */
export function ImageLibrary({ library, expanded, onAdd, onSelect, onRename, onRemove }: Props) {
    return <aside className={`image-library floating ${expanded ? 'expanded' : 'collapsed'}`} aria-label="Image library">
        <div className="library-brand">
            <a className="brand" href="../index.html" aria-label="Image Annotator home" data-tooltip="Home"><img className="brand-logo" src={brandLogo} alt="" width={29} height={29} />
                <h1 className={expanded ? '' : 'sr-only'}>Image Annotator</h1></a>
        </div>
        <div className="library-heading">
            {expanded && <h2>Images</h2>}
            <Button icon="plus" variant={library.activeId === null ? 'secondary' : 'ghost'} className="add-image" aria-label="Add image" title="Add image" onClick={onAdd}>{expanded ? 'Add' : undefined}</Button>
        </div>
        <div className="library-list">
            {library.documents.map(({ id, history }) => {
                const { image, annotations } = history.current;
                return <div key={id} className={`image-row${library.activeId === id ? ' selected' : ''}`}>
                    <button className="image-row-select" type="button" data-tooltip={image.name} aria-label={`Select image ${image.name}`} aria-pressed={library.activeId === id} onClick={() => onSelect(id)}>
                        <img src={image.thumbnail ?? image.src} alt="" className="image-thumb" loading="lazy" draggable={false} />
                        {expanded && <span className="image-row-text"><strong>{image.name}</strong><span>{image.width} × {image.height} · {annotations.length} {annotations.length === 1 ? 'mark' : 'marks'}</span></span>}
                    </button>
                    {expanded && <div className="image-row-actions">
                        <Button icon="pencil" iconSize={13} aria-label={`Rename image ${image.name}`} title="Rename" onClick={() => onRename(id, image.name)} />
                        <Button icon="trash-2" iconSize={13} aria-label={`Delete image ${image.name}`} title="Delete" onClick={() => onRemove(id, image.name)} />
                    </div>}
                </div>;
            })}
            {expanded && !library.documents.length && <p className="library-empty">No images</p>}
        </div>
    </aside>;
}
