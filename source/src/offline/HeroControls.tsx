/** Offline-only adapter. The normal Vite build imports the official HeroUI React package. */
import type { ButtonHTMLAttributes, InputHTMLAttributes, TextareaHTMLAttributes } from 'react';

export function Button({ variant = 'ghost', size = 'sm', isDisabled, isIconOnly, onPress, className = '', ...props }:
    ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string; isDisabled?: boolean; isIconOnly?: boolean; onPress?: () => void }) {
    return <button {...props} disabled={isDisabled} onClick={onPress} className={`button button--${size} button--${variant} ${isIconOnly ? 'button--icon-only' : ''} ${className}`} />;
}
export function Input({className = '', ...props}: InputHTMLAttributes<HTMLInputElement>) {
    return <input {...props} className={`input ${className}`} />;
}
export function TextArea({className = '', ...props}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
    return <textarea {...props} className={`textarea ${className}`} />;
}
