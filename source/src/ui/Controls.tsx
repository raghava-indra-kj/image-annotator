import { useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Button as HeroButton } from '@heroui/react';
import { Icon, type IconName } from './Icon';

interface ButtonProps extends Pick<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'title' | 'type' | 'className' | 'disabled' | 'aria-label' | 'aria-pressed' | 'aria-expanded'> {
    icon?: IconName;
    iconSize?: number;
    variant?: 'primary' | 'secondary' | 'ghost';
    onClick?: () => void;
}

export function Button({ children, icon, iconSize = 17, variant = 'ghost', className = '', disabled, onClick, type = 'button', title, ...props }: ButtonProps) {
    return <HeroButton {...props} data-tooltip={title ?? props['aria-label'] ?? (typeof children === 'string' ? children : undefined)} type={type} size="sm" variant={variant} isDisabled={disabled} isIconOnly={!children}
        onPress={onClick} className={`mf-button button--${variant} ${!children ? 'icon-only' : ''} ${className}`}>
        {icon && <Icon name={icon} size={iconSize} />}{children}
    </HeroButton>;
}

export function Dialog({ title, children, onClose, extraClass = '' }: { title: string; children: ReactNode; onClose: () => void; extraClass?: string }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const id = useId();
    useLayoutEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);
    return <dialog ref={dialog} aria-labelledby={id} className={`mf-dialog ${extraClass}`}
        onCancel={event => { event.preventDefault(); onClose(); }}
        onClick={event => { if (event.target === dialog.current && (event.clientX < dialog.current.getBoundingClientRect().left || event.clientX > dialog.current.getBoundingClientRect().right || event.clientY < dialog.current.getBoundingClientRect().top || event.clientY > dialog.current.getBoundingClientRect().bottom)) onClose(); }}>
        <div className="dialog-head"><h2 id={id}>{title}</h2><Button icon="x" aria-label="Close dialog" title="Close" onClick={onClose} /></div>
        {children}
    </dialog>;
}
