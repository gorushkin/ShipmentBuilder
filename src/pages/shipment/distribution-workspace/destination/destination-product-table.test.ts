import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { expect, it, vi } from 'vitest';

import { DestinationProductTable } from './destination-product-table';

const rows = [
    { boxes: 1, code: 'P1', id: 'P1', isMarked: true, name: 'Первый', units: 10 },
    { boxes: 1, code: 'P2', id: 'P2', isMarked: false, name: 'Второй', units: 5 },
];

it('highlights the destination product without invoking selection while rendering', () => {
    const onSelect = vi.fn();
    const markup = renderToStaticMarkup(
        createElement(DestinationProductTable, { onSelect, rows, selectedProductId: 'P2' })
    );
    expect(markup.match(/aria-selected="true"/g)).toHaveLength(1);
    expect(markup.match(/tabindex="0"/g)).toHaveLength(2);
    expect(onSelect).not.toHaveBeenCalled();
});

it('keeps selection visible while selection is disabled during processing', () => {
    const markup = renderToStaticMarkup(createElement(DestinationProductTable, { rows, selectedProductId: 'P1' }));
    expect(markup).toContain('aria-selected="true"');
    expect(markup).not.toContain('tabindex="0"');
});
