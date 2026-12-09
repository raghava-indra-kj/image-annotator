/** A viewport-clamped, keyboard-accessible tooltip layer for the editor controls. */
export function installTooltips(): void {
    let target: HTMLElement | null = null;
    let tooltip: HTMLDivElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tooltipId = 'editor-control-tooltip';

    function clear() {
        clearTimeout(timer);
        if (target?.getAttribute('aria-describedby') === tooltipId) target.removeAttribute('aria-describedby');
        tooltip?.remove();
        target = null;
        tooltip = null;
    }

    function control(node: EventTarget | null): HTMLElement | null {
        return node instanceof Element ? node.closest<HTMLElement>('[data-tooltip]') : null;
    }

    function show(element: HTMLElement, delay: number) {
        if (element === target) return;
        clear();
        if (!element.dataset.tooltip) return;
        target = element;
        timer = setTimeout(() => {
            if (target !== element || !element.isConnected) { clear(); return; }
            const text = element.dataset.tooltip;
            if (!text) { clear(); return; }
            tooltip = document.createElement('div');
            tooltip.className = 'custom-tooltip';
            tooltip.id = tooltipId;
            tooltip.setAttribute('role', 'tooltip');
            tooltip.textContent = text;
            tooltip.style.visibility = 'hidden';
            (element.closest('dialog[open]') ?? document.body).append(tooltip);
            const anchor = element.getBoundingClientRect();
            const size = tooltip.getBoundingClientRect();
            const gap = 8;
            const left = Math.max(gap, Math.min(innerWidth - size.width - gap, anchor.left + (anchor.width - size.width) / 2));
            const above = anchor.top - size.height - gap;
            const below = anchor.bottom + gap;
            const top = Math.max(gap, Math.min(innerHeight - size.height - gap, above >= gap ? above : below));
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
            tooltip.style.visibility = 'visible';
            if (!element.hasAttribute('aria-describedby')) element.setAttribute('aria-describedby', tooltipId);
        }, delay);
    }

    document.addEventListener('pointerover', event => {
        if (event.pointerType === 'touch') return;
        const element = control(event.target);
        if (element) show(element, 350);
    });
    document.addEventListener('pointerout', event => {
        if (target && control(event.target) === target && control(event.relatedTarget) !== target) clear();
    });
    document.addEventListener('focusin', event => {
        const element = control(event.target);
        if (element?.matches(':focus-visible')) show(element, 0);
        else clear();
    });
    document.addEventListener('focusout', clear);
    document.addEventListener('pointerdown', clear, true);
    document.addEventListener('keydown', event => { if (event.key === 'Escape') clear(); });
    document.addEventListener('scroll', clear, true);
    window.addEventListener('resize', clear);
    window.addEventListener('blur', clear);
}
