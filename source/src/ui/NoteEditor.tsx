import { useState } from 'react';
import type { Annotation, Mark, StrokeWeight } from '../editor/model';
import { Input, TextArea } from '@heroui/react';
import { badgeTextColor, resolveStrokeWeight } from '../editor/model';
import { ColorPalette } from './ColorPalette';
import { StrokeWeightPicker } from './StrokeWeightPicker';
import { Icon, type IconName } from './Icon';
import { Button, Dialog } from './Controls';

export const kindInfo: Record<Mark['type'], { name: string; icon: IconName }> = {
    pin: { name: 'Pin', icon: 'map-pin' },
    rect: { name: 'Region', icon: 'square-dashed' },
    freehand: { name: 'Freehand', icon: 'highlighter' },
};

export function NoteEditor({ entry, isNew, onSave, onDelete, onClose }: {
    entry: Annotation; isNew: boolean; onSave: (entry: Annotation) => void; onDelete: () => void; onClose: () => void;
}) {
    const [comment, setComment] = useState(entry.comment);
    const [value, setValue] = useState(entry.value?.toString() ?? '');
    const [color, setColor] = useState(entry.color);
    const [weight, setWeight] = useState<StrokeWeight>(resolveStrokeWeight(entry.strokeWeight));
    const kind = kindInfo[entry.mark.type];
    const valid = Boolean(comment.trim()) && (!value || Number.isFinite(Number(value)));
    return <Dialog title={isNew ? 'Add annotation' : 'Edit annotation'} onClose={onClose}>
        <form onSubmit={event => {
            event.preventDefault();
            if (valid) onSave({ ...entry, comment: comment.trim(), value: value === '' ? undefined : Number(value), color, ...(entry.mark.type !== 'pin' ? { strokeWeight: weight } : {}) });
        }}>
            <div className="dialog-content">
                <div className="kind-line"><b className="mark-index" style={{ background: color, color: badgeTextColor(color) }}>{entry.id}</b><Icon name={kind.icon} size={16} />{kind.name}</div>
                <label className="field">Comment<TextArea className="textarea" autoFocus required placeholder="Comment" value={comment} onChange={event => setComment(event.target.value)}
                    onKeyDown={event => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') event.currentTarget.form?.requestSubmit(); }} /></label>
                <label className="field"><span>Numeric value <small>Optional</small></span>
                    <Input className="input" type="number" step="any" placeholder="e.g. 20" value={value} onChange={event => setValue(event.target.value)} />
                </label>
                <fieldset className="color-field"><legend>Color</legend><ColorPalette color={color} onChange={setColor} /></fieldset>
                {entry.mark.type !== 'pin' && <fieldset className="weight-field"><legend>Line weight</legend><StrokeWeightPicker weight={weight} onChange={setWeight} /></fieldset>}
            </div>
            <div className="dialog-actions">{!isNew && <Button className="delete-button" onClick={onDelete}>Delete</Button>}
                <Button variant="secondary" onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={!valid}>Save</Button>
            </div>
        </form>
    </Dialog>;
}
