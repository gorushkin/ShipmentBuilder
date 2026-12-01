import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect, it, vi } from 'vitest';

import { SourceProductTable } from './source-product-table';

const rows = [
    {
        boxes: 1,
        code: '10001',
        containers: 1,
        id: 'L1',
        isMarked: false,
        name: 'Товар',
        productId: 'P1',
        sourceLineId: 'L1',
        units: 10,
    },
    {
        boxes: 1,
        code: '10001',
        containers: 1,
        id: 'L2',
        isMarked: false,
        name: 'Товар',
        productId: 'P1',
        sourceLineId: 'L2',
        units: 10,
    },
];

it('highlights only the selected source row rather than all rows with its product identity', () => {
    const onSelect = vi.fn();
    const markup = renderToStaticMarkup(createElement(SourceProductTable, { onSelect, rows, selectedRowId: 'L2' }));
    expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(markup.match(/aria-selected="false"/g)).toHaveLength(1);
    expect(onSelect).not.toHaveBeenCalled();
});

it('renders no visual selection without an explicit mouse row identity', () => {
    const markup = renderToStaticMarkup(createElement(SourceProductTable, { rows }));
    expect(markup).not.toContain('aria-selected="true"');
    expect(markup).not.toContain('tabindex="0"');
});
