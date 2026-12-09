import { colorOptions } from '../editor/workspace';
import { badgeTextColor } from '../editor/model';
import { Icon } from './Icon';

export function ColorPalette({ color, onChange }: { color: string; onChange: (color: string) => void }) {
    return <div className="swatches" role="group" aria-label="Marker colors">
        {colorOptions.map(([name, hex]) => <button type="button" key={hex} aria-label={name} data-tooltip={`${name} · ${hex}`} aria-pressed={color === hex}
            style={{ background: hex, color: badgeTextColor(hex) }} onClick={() => onChange(hex)}>{color === hex && <Icon name="check" size={15} />}</button>)}
    </div>;
}
