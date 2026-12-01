import { Box } from 'lucide-react';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { SourceProductTableRow } from '@/pages/shipment/distribution-workspace/table-types';
import { number } from '@/pages/shipment/shared/format';
import { selectableRowClassName, tableHeadClassName, tableCellClassName } from '@/pages/shipment/shared/table-styles';

const ProductTableHeader = () => {
    return (
        <TableHeader>
            <TableRow>
                {['Код товара', 'Наименование', 'ЧЗ', 'ШТ', 'Кол-во мест', 'Контейнеров'].map((label) => (
                    <TableHead className={tableHeadClassName} scope="col" key={label}>
                        {label}
                    </TableHead>
                ))}
            </TableRow>
        </TableHeader>
    );
};

type SourceProductTableProps = {
    onSelect?: (row: SourceProductTableRow) => void;
    rows: SourceProductTableRow[];
    selectedRowId?: null | string;
};

export const SourceProductTable = (props: SourceProductTableProps) => {
    const { onSelect, rows, selectedRowId } = props;

    if (rows.length === 0) {
        return (
            <div className="grid min-h-full content-center justify-items-center gap-3 p-6 text-center">
                <div className="mb-1 grid size-15 place-items-center rounded-[18px] bg-[#f0f4fb] text-[#9aaac3] [&>svg]:size-7 [&>svg]:text-inherit">
                    <Box className="size-4 text-[#6582b3]" aria-hidden="true" />
                </div>
                <h3 className="text-[14px] leading-[1.6] font-semibold text-[#59677e]">Все товары распределены</h3>
            </div>
        );
    }

    return (
        <Table containerClassName="overflow-visible" className="tabular-nums" aria-label="Товары к распределению">
            <ProductTableHeader />
            <TableBody>
                {rows.map((row) => (
                    <TableRow
                        aria-selected={selectedRowId === row.id}
                        className={onSelect ? selectableRowClassName : undefined}
                        data-active={selectedRowId === row.id}
                        key={row.id}
                        onClick={onSelect ? () => onSelect(row) : undefined}
                        onKeyDown={(event) => {
                            if (onSelect && (event.key === 'Enter' || event.key === ' ')) {
                                event.preventDefault();
                                onSelect(row);
                            }
                        }}
                        tabIndex={onSelect ? 0 : undefined}
                    >
                        <TableCell className={tableCellClassName}>{row.code}</TableCell>
                        <TableCell className={tableCellClassName}>{row.name}</TableCell>
                        <TableCell className={tableCellClassName}>{row.isMarked ? 'Да' : 'Нет'}</TableCell>
                        <TableCell className={tableCellClassName}>{number(row.units, 0)}</TableCell>
                        <TableCell className={tableCellClassName}>{number(row.boxes)}</TableCell>
                        <TableCell className={tableCellClassName}>
                            {row.containerName ?? number(row.containers, 0)}
                        </TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
};
