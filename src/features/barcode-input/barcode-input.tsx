import { useLayoutEffect, useRef } from 'react';

import { ScanBarcode } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { commands } from '@/features/command-config';
import { barcodeShortcuts } from '@/features/keyboard-input';

import { useBarcodeInput } from './use-barcode-input';

type BarcodeInputProps = {
    isProcessing: boolean;
    onCompleted: (value: string) => void;
};

export const BarcodeInput = observer((props: BarcodeInputProps) => {
    const { isProcessing, onCompleted } = props;
    const controller = useBarcodeInput(onCompleted);
    const inputRef = useRef<HTMLInputElement>(null);
    const isExpanded = controller.isExpanded;

    useLayoutEffect(() => {
        if (isExpanded) {
            inputRef.current?.focus({ preventScroll: true });
        }
    }, [isExpanded]);

    return (
        <div className="flex min-w-0 flex-none items-center gap-2" aria-label="Ввод штрихкода">
            <div className={isExpanded ? 'w-80 min-w-[180px]' : 'sr-only'}>
                <label className="sr-only" htmlFor="barcode-input">
                    Штрихкод или команда
                </label>
                <Input
                    aria-label="Штрихкод"
                    aria-describedby="barcode-completion-hint"
                    id="barcode-input"
                    data-main-command-input=""
                    readOnly={isProcessing}
                    autoComplete="off"
                    placeholder="Штрихкод или команда → Enter/Tab"
                    ref={inputRef}
                />
                <span id="barcode-completion-hint" className="sr-only">
                    Введите штрихкод или букву команды и нажмите Enter. Сканер завершает ввод Tab.
                </span>
            </div>
            <Button
                className="text-[11px] leading-[1.428571] [&_kbd]:rounded-[3px] [&_kbd]:border-summary-border [&_kbd]:px-1 [&_kbd]:py-px [&_kbd]:font-[650] [&_kbd]:text-muted-foreground"
                shortcut={barcodeShortcuts.toggle}
                title={commands.barcodeToggle.description}
                aria-controls="barcode-input"
                aria-expanded={isExpanded}
                onClick={() => controller.toggle()}
                size="sm"
                type="button"
                variant="outline"
            >
                <ScanBarcode className="size-3.5" aria-hidden="true" />
                {commands.barcodeToggle.label}
            </Button>
        </div>
    );
});
