import { describe, expect, it } from 'vitest';

import { parseCommands } from '@/features/command-config';
import { commandBarcodes } from '@/features/shipment-orchestrator/command-input';

import { createBarcodeCatalog, createKeyboardReference } from './reference-data';

describe('prototype reference projections', () => {
    it('uses the active command registry and exact current place codes', () => {
        const places = [
            { barcode: 'display', id: 'T1', number: 'Место 1', orderId: 'ORD-001', scanBarcode: 'ТМ-001', sequence: 1 },
        ];
        const catalog = createBarcodeCatalog(places);
        expect(catalog.at(-1)?.items.map((item) => item.barcode)).toEqual(Object.keys(commandBarcodes));
        expect(catalog.at(-2)?.items).toEqual([{ barcode: 'ТМ-001', name: 'Место 1' }]);
        expect(createBarcodeCatalog().at(-2)?.items).toEqual([]);
        expect(catalog[2].items).toHaveLength(4);
    });

    it('shows effective overrides, disabled assignments and statuses independent of labels', () => {
        const configuration = parseCommands(
            'commands:\n  printReports:\n    label: Отчёты\n    shortcut: o\n  historyToggle:\n    shortcut: null\n  mix:\n    description: Любое описание'
        );
        const rows = createKeyboardReference(configuration);
        expect(rows.find((row) => row.id === 'printReports')).toMatchObject({
            barcode: 'O',
            key: 'O → Enter / Tab',
            label: 'Отчёты',
        });
        expect(rows.find((row) => row.id === 'historyToggle')?.key).toBe('Не назначена');
        expect(rows.find((row) => row.id === 'historyToggle')?.barcode).toBeNull();
        expect(rows.find((row) => row.id === 'barcodeToggle')?.barcode).toBeNull();
        expect(rows.find((row) => row.id === 'barcodeToggle')?.key).toBe('F2');
        expect(rows.find((row) => row.id === 'mix')?.status).toContain('Планируется');
        expect(rows.find((row) => row.id === 'print1CLabels')?.status).toContain('Заглушка');
    });
});
