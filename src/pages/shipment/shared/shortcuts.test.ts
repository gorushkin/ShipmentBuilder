import { expect, it } from 'vitest';

import { commands } from '@/features/command-config';
import { barcodeShortcuts, normalizeShortcut } from '@/features/keyboard-input';

import { shipmentShortcuts } from './shortcuts';

it('keeps all defaults unique and reserves only F2/F3 as immediate service keys', () => {
    const assignments = Object.values(commands).map((command) => normalizeShortcut(command.shortcut));
    expect(new Set(assignments).size).toBe(assignments.length);
    expect(barcodeShortcuts.toggle).toBe('F2');
    expect(shipmentShortcuts.historyToggle).toBe('F3');
    expect(shipmentShortcuts.returnRow).toBe('f');
    expect(shipmentShortcuts.deleteTransportPlace).toBe('k');
    expect(assignments.filter((value) => !/^[a-z]$/.test(value))).toEqual(['f2', 'f3']);
});
