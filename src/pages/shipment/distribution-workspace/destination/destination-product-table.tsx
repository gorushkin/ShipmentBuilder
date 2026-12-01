import { Box } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { DestinationProductTableRow } from '@/pages/shipment/distribution-workspace/table-types';
import { number } from '@/pages/shipment/shared/format';
import { selectableRowClassName, tableHeadClassName, tableCellClassName } from '@/pages/shipment/shared/table-styles';

const TransportPlaceProductTableHeader = () => {
    return (
        <TableHeader>
            <TableRow>
                {['Код товара', 'Наименование', 'ЧЗ', 'ШТ', 'Кол-во мест'].map((label) => (
                    <TableHead className={tableHeadClassName} scope="col" key={label}>
                        {label}
                    </TableHead>
                ))}
            </TableRow>
        </TableHeader>
    );
};

type DestinationProductTableProps = {
    filtered?: boolean;
    onSelect?: (productId: string) => void;
    rows: DestinationProductTableRow[];
    selectedProductId?: string | null;
};

export const DestinationProductTable = observer((props: DestinationProductTableProps) => {
    const { filtered = true, onSelect, rows, selectedProductId } = props;

    if (rows.length === 0) {
        return (
            <div className="grid content-center justify-items-center gap-3 p-6 text-center">
                <div className="mb-1 grid size-15 place-items-center rounded-[18px] bg-[#f0f4fb] text-[#9aaac3] [&>svg]:size-7 [&>svg]:text-inherit">
                    <Box className="size-4 text-[#6582b3]" aria-hidden="true" />
                </div>
                <h3 className="text-[14px] leading-[1.6] font-semibold text-[#59677e]">
                    {filtered ? 'В транспортном месте нет товаров' : 'В транспортных местах нет товаров'}
                </h3>
            </div>
        );
    }

    return (
        <Table
            containerClassName="overflow-visible"
            className="tabular-nums"
            aria-label={filtered ? 'Товары активного транспортного места' : 'Товары всех транспортных мест'}
        >
            <TransportPlaceProductTableHeader />
            <TableBody>
                {rows.map((row) => (
                    <TableRow
                        key={row.id}
                        aria-selected={selectedProductId === row.id}
                        data-active={selectedProductId === row.id}
                        className={onSelect ? selectableRowClassName : undefined}
                        tabIndex={onSelect ? 0 : undefined}
                        onClick={onSelect ? () => onSelect(row.id) : undefined}
                        onKeyDown={(event) => {
                            if (onSelect && (event.key === 'Enter' || event.key === ' ')) {
                                event.preventDefault();
                                onSelect(row.id);
                            }
                        }}
                    >
                        <TableCell className={tableCellClassName}>{row.code}</TableCell>
                        <TableCell className={tableCellClassName}>{row.name}</TableCell>
                        <TableCell className={tableCellClassName}>{row.isMarked ? 'Да' : 'Нет'}</TableCell>
                        <TableCell className={tableCellClassName}>{number(row.units, 0)}</TableCell>
                        <TableCell className={tableCellClassName}>{number(row.boxes)}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
});
