import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import type { Product } from '@/domain/shipment/types';
import { resolveCommand } from '@/features/shipment-orchestrator/command-input';
import { number } from '@/pages/shipment/shared/format';

type PartialQuantityDialogProps = {
    context: { direction: 'transfer' | 'return'; maximum: number; product: Product; scopeLabel: string } | null;
    error: string | null;
    isProcessing: boolean;
    onCancel: () => void;
    onConfirm: (quantity: number) => void;
};

export const PartialQuantityDialog = (props: PartialQuantityDialogProps) => {
    const { context, error, isProcessing, onCancel, onConfirm } = props;
    const isReturn = context?.direction === 'return';
    const [value, setValue] = useState('');
    const input = useRef<HTMLInputElement>(null);

    const quantity = Number(value);
    const isValid = Boolean(
        context && /^\d+$/.test(value) && Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= context.maximum
    );

    return (
        <Dialog
            open
            onCommand={(value) => {
                if (!isProcessing && resolveCommand(value)?.isCancel) {
                    onCancel();
                }
            }}
            onOpenChange={(open, details) => {
                if (!open && isProcessing) {
                    details.cancel();
                    return;
                }

                if (!open) {
                    onCancel();
                }
            }}
        >
            <DialogContent initialFocus={input} showCloseButton={!isProcessing}>
                <DialogHeader>
                    <DialogTitle>{isReturn ? 'Вернуть количество' : 'Переместить количество'}</DialogTitle>
                    <DialogDescription>
                        {context
                            ? `${context.product.code} · ${context.product.name}. ${context.scopeLabel}. Доступно: ${number(context.maximum, 0)} ШТ.`
                            : 'Выберите товарную строку для операции.'}
                    </DialogDescription>
                </DialogHeader>

                <form
                    className="grid gap-6"
                    onSubmit={(event) => {
                        event.preventDefault();

                        if (isValid && !isProcessing) {
                            onConfirm(quantity);
                        }
                    }}
                >
                    <label className="grid gap-2 font-medium">
                        Количество, ШТ
                        <input
                            ref={input}
                            id="partial-quantity-input"
                            aria-describedby="partial-quantity-hint"
                            disabled={isProcessing}
                            inputMode="numeric"
                            onChange={(event) => setValue(event.target.value)}
                            placeholder="Введите количество"
                            type="text"
                            value={value}
                        />
                        <span className="text-sm font-normal text-muted-foreground" id="partial-quantity-hint">
                            Только целые значения от 1 до {context ? number(context.maximum, 0) : '—'}.
                        </span>
                    </label>
                    {error && <p role="alert">{error}</p>}

                    <DialogFooter>
                        <Button disabled={isProcessing} onClick={onCancel} type="button" variant="outline">
                            Отмена
                        </Button>
                        <Button disabled={!isValid || isProcessing} type="submit">
                            {isReturn ? 'Вернуть' : 'Переместить'}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    );
};
