import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect, it, vi } from 'vitest';

import type { SourceProductTableRow } from '@/pages/shipment/distribution-workspace/table-types';

import { SourceTable } from './source-table';

const { runtime, table } = vi.hoisted(() => ({
    runtime: {
        shipmentOrchestrator: {
            canInteractWithSource: true,
            canSelectProduct: true,
            canSelectSourceRow: false,
            dataStore: { hasSnapshot: true },
            isProcessing: false,
            machine: { isAwaitingScan: vi.fn(() => true) },
            selectContainer: vi.fn(),
            selectedSourceLineId: null,
            selectProduct: vi.fn(),
            selectSourceRow: vi.fn(),
            sourceFilter: null as null | { productId: string; type: 'product' },
            state: 'AwaitingScan',
        },
    },
    table: vi.fn<(props: { onSelect?: (row: SourceProductTableRow) => void }) => null>(() => null),
}));

vi.mock('@/integration/environment', () => ({ useRuntime: () => runtime }));
vi.mock('./source-product-table', () => ({ SourceProductTable: table }));

it('dispatches aggregate product clicks locally and enables row selection under a product filter', () => {
    const row: SourceProductTableRow = {
        boxes: 1,
        code: '1',
        containers: 2,
        id: 'P1',
        isMarked: false,
        name: 'Товар',
        units: 10,
    };
    const workflow = runtime.shipmentOrchestrator;
    renderToStaticMarkup(createElement(SourceTable, { containerRows: [], isProductMode: true, productRows: [row] }));
    const props = table.mock.lastCall?.[0];
    props?.onSelect?.(row);
    expect(workflow.selectProduct).toHaveBeenCalledExactlyOnceWith('P1');
    expect(workflow.selectSourceRow).not.toHaveBeenCalled();

    workflow.sourceFilter = { productId: 'P1', type: 'product' };
    workflow.canSelectProduct = false;
    workflow.canSelectSourceRow = true;
    workflow.state = 'ProductSelected';
    workflow.machine.isAwaitingScan.mockReturnValue(false);
    renderToStaticMarkup(createElement(SourceTable, { containerRows: [], isProductMode: true, productRows: [row] }));
    table.mock.lastCall?.[0].onSelect?.({ ...row, id: 'L2', sourceLineId: 'L2' });
    expect(workflow.selectSourceRow).toHaveBeenCalledExactlyOnceWith('L2');
    workflow.isProcessing = true;
    workflow.canSelectSourceRow = false;
    renderToStaticMarkup(createElement(SourceTable, { containerRows: [], isProductMode: true, productRows: [row] }));
    expect(table.mock.lastCall?.[0]).toMatchObject({ onSelect: undefined });
});
