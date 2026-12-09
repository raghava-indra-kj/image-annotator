import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import { emptyLibrary, restoreLibrary } from './editor/library';
import { installTooltips } from './ui/tooltips';
import './ui/styles/heroui.css';
import './ui/styles/globals.css';

/** The editor also works when the browser disables persistent storage. */
async function bootstrap(): Promise<void> {
    let state = emptyLibrary;
    let storageError = false;
    try { state = await restoreLibrary(); } catch { storageError = true; }
    installTooltips();
    createRoot(document.getElementById('root')!).render(
        <StrictMode><App initial={state} storageError={storageError} /></StrictMode>,
    );
}
void bootstrap();
