import { strokeWeightOptions, type StrokeWeight } from '../editor/model';
import { Button } from './Controls';

export function StrokeSample({ weight }: { weight: StrokeWeight }) {
    const size = strokeWeightOptions.find(option => option.id === weight)!.preview;
    return <svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true"><path d="M3 8h14" stroke="currentColor" strokeWidth={size} strokeLinecap="round" /></svg>;
}

export function StrokeWeightPicker({ weight, onChange }: { weight: StrokeWeight; onChange: (weight: StrokeWeight) => void }) {
    return <div className="stroke-weight-options" role="group" aria-label="Line weight options">
        {strokeWeightOptions.map(option => <Button key={option.id} className={'weight-option' + (weight === option.id ? ' active-control' : '')}
            aria-pressed={weight === option.id} aria-label={option.label + ' line'} title={option.label + ' line'} onClick={() => onChange(option.id)}>
            <StrokeSample weight={option.id} /><span>{option.label}</span>
        </Button>)}
    </div>;
}
