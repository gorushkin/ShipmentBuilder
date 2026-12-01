import { useEffect, useId, useRef, useState } from 'react';
import type { MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import { BarcodeIcon, InfoIcon, KeyboardIcon, PrinterIcon, XIcon } from 'lucide-react';
import { observer } from 'mobx-react-lite';

import { Button } from '@/components/ui/button';
import { useApplication } from '@/integration/environment';

import { createOrderInfo } from './order-info';
import { createReferencePrinter } from './print-reference';
import { BarcodeCatalog, KeyboardReference } from './reference-content';
import { createBarcodeCatalog, createKeyboardReference } from './reference-data';

type ReferenceView = 'info' | 'barcodes' | 'keyboard';

const referenceTitles = { barcodes: 'Штрихкоды', info: 'Информация о заказе', keyboard: 'Горячие клавиши' };

export const PrototypeOrderInfo = observer(() => {
    const { portal, runtime, surface } = useApplication();
    const sections = createOrderInfo(runtime.shipmentOrchestrator.data?.transportPlaces);
    const [view, setView] = useState<ReferenceView | null>(null);
    const open = view !== null;
    const content = useRef<HTMLDivElement>(null);
    const printer = useRef<ReturnType<typeof createReferencePrinter> | null>(null);
    const trigger = useRef<HTMLButtonElement | null>(null);
    const [feedback, setFeedback] = useState('');
    const [error, setError] = useState('');
    const [bounds, setBounds] = useState({ height: 0, left: 0, top: 0, width: 0 });
    const request = useRef(0);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const panelId = useId();

    useEffect(() => {
        const currentPrinter = createReferencePrinter();
        printer.current = currentPrinter;

        const update = () => {
            const rect = surface.getBoundingClientRect();
            const top = Math.max(0, rect.top);
            const left = Math.max(0, rect.left);

            setBounds({
                height: Math.max(0, Math.min(window.innerHeight, rect.bottom) - top),
                left,
                top,
                width: Math.max(0, Math.min(window.innerWidth, rect.right) - left),
            });
        };
        const observer = new ResizeObserver(update);
        observer.observe(surface);
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        update();

        return () => {
            currentPrinter.dispose();
            observer.disconnect();
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', update, true);
            request.current += 1;
            clearTimeout(timer.current);
        };
    }, [surface]);

    const toggle = (next: ReferenceView, button: HTMLButtonElement) => {
        trigger.current = button;
        request.current += 1;
        clearTimeout(timer.current);
        setFeedback('');
        setError('');
        setView((value) => (value === next ? null : next));
    };

    const close = (event: MouseEvent<HTMLButtonElement>) => {
        request.current += 1;
        clearTimeout(timer.current);
        setView(null);
        setError('');
        if (event.detail > 0 && !runtime.keyboard.scope) {
            surface.querySelector<HTMLInputElement>('[data-main-command-input]')?.focus({ preventScroll: true });
            return;
        }

        trigger.current?.focus({ preventScroll: true });
    };

    const copy = async (barcode: string) => {
        const current = ++request.current;
        setError('');

        try {
            if (!navigator.clipboard?.writeText) {
                throw new Error('Clipboard unavailable');
            }

            await navigator.clipboard.writeText(barcode);

            if (current !== request.current) {
                return;
            }

            setFeedback('Скопировано');
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setFeedback(''), 2000);
        } catch {
            if (current === request.current) {
                setError('Не удалось скопировать штрихкод. Попробуйте ещё раз.');
            }
        }
    };

    const print = async () => {
        const material = content.current?.querySelector<HTMLElement>('[data-reference-content]');
        if (!material || !view) {
            return;
        }

        setError('');
        try {
            await printer.current?.print(referenceTitles[view], material);
        } catch (cause) {
            const detail = cause instanceof Error ? cause.message : 'Попробуйте ещё раз.';
            setError(`Не удалось подготовить печать. ${detail}`);
        }
    };

    return (
        <>
            {createPortal(
                <div
                    data-slot="prototype-order-info"
                    className="pointer-events-none fixed z-40 overflow-hidden text-sm text-foreground"
                    style={bounds}
                >
                    {open && (
                        <section
                            id={panelId}
                            aria-label={view === 'info' ? 'Штрихкоды заказа' : referenceTitles[view]}
                            className="pointer-events-auto absolute bottom-16 left-4 flex max-h-[calc(100%-5rem)] w-[42rem] max-w-[calc(100%-2rem)] flex-col rounded-xl border bg-popover text-popover-foreground shadow-lg"
                        >
                            <div className="flex shrink-0 items-center justify-between gap-2 border-b p-3">
                                <h2 className="text-sm font-semibold">{referenceTitles[view]}</h2>
                                {view !== 'info' && (
                                    <Button variant="outline" size="sm" onClick={() => void print()}>
                                        <PrinterIcon aria-hidden="true" />
                                        Печать
                                    </Button>
                                )}
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={
                                        view === 'info'
                                            ? 'Закрыть информацию о заказе'
                                            : `Закрыть ${referenceTitles[view]}`
                                    }
                                    onClick={close}
                                >
                                    <XIcon aria-hidden="true" />
                                </Button>
                            </div>
                            <div ref={content} data-reference-scroll className="min-h-0 overflow-auto p-3">
                                {view === 'barcodes' && (
                                    <BarcodeCatalog
                                        sections={createBarcodeCatalog(
                                            runtime.shipmentOrchestrator.data?.transportPlaces
                                        )}
                                    />
                                )}
                                {view === 'keyboard' && <KeyboardReference rows={createKeyboardReference()} />}
                                {view === 'info' && (
                                    <>
                                        <p className="mb-3 text-xs text-muted-foreground">
                                            Нажмите на штрихкод, чтобы скопировать
                                        </p>
                                        {sections.map((section) => (
                                            <div key={section.title} className="mb-4 last:mb-0">
                                                <h3 className="mb-2 text-xs font-semibold text-muted-foreground">
                                                    {section.title}
                                                </h3>
                                                {section.items.length === 0 && (
                                                    <p className="text-xs text-muted-foreground">
                                                        Транспортные места ещё не созданы
                                                    </p>
                                                )}
                                                {section.items.map((item) => (
                                                    <div
                                                        key={item.barcode}
                                                        className="flex items-center justify-between gap-3 py-1"
                                                    >
                                                        <span className="min-w-0 break-words">{item.name}</span>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="font-mono"
                                                            aria-label={`Копировать ${item.barcode}`}
                                                            onClick={() => void copy(item.barcode)}
                                                        >
                                                            {item.barcode}
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        ))}
                                    </>
                                )}
                            </div>
                            {error && (
                                <p role="alert" className="shrink-0 border-t p-3 text-xs text-destructive">
                                    {error}
                                </p>
                            )}
                        </section>
                    )}
                </div>,
                portal
            )}
            <div className="flex flex-none items-center gap-2">
                <span role="status" className="rounded bg-background text-xs text-success">
                    {feedback}
                </span>
                {(['info', 'barcodes', 'keyboard'] as const).map((item) => (
                    <Button
                        key={item}
                        variant="outline"
                        size="sm"
                        className="text-[11px] leading-[1.428571]"
                        aria-expanded={view === item}
                        aria-controls={view === item ? panelId : undefined}
                        onClick={(event) => toggle(item, event.currentTarget)}
                    >
                        {item === 'info' && <InfoIcon aria-hidden="true" />}
                        {item === 'barcodes' && <BarcodeIcon aria-hidden="true" />}
                        {item === 'keyboard' && <KeyboardIcon aria-hidden="true" />}
                        {referenceTitles[item]}
                    </Button>
                ))}
            </div>
        </>
    );
});
