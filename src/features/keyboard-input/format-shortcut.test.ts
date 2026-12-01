import { expect, it } from 'vitest';

import { formatShortcut } from './format-shortcut';

it('describes completed letters without advertising an immediate ARIA hotkey', () => {
    expect(formatShortcut('n')).toEqual({ aria: '', label: 'N' });
    expect(formatShortcut('N')).toEqual({ aria: '', label: 'N' });
    expect(formatShortcut('F2')).toEqual({ aria: 'F2', label: 'F2' });
    expect(formatShortcut('F3')).toEqual({ aria: 'F3', label: 'F3' });
});
