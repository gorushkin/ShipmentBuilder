import { normalizeShortcut } from './keyboard-manager';

export const formatShortcut = (shortcut: string): { aria: string; label: string } => {
    const token = normalizeShortcut(shortcut).toUpperCase();

    if (/^F[23]$/.test(token)) {
        return { aria: token, label: token };
    }

    return { aria: '', label: token };
};
