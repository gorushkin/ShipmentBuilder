import { createBarcodeImage } from './barcode-image';
import { createBarcodeCatalog, createCommandReference, createKeyboardReference, keyboardRules } from './reference-data';

type BarcodeCatalogProps = { sections: ReturnType<typeof createBarcodeCatalog> };

export const BarcodeCatalog = (props: BarcodeCatalogProps) => {
    const { sections } = props;

    return (
        <div data-reference-content="barcodes">
            <p className="mb-4 text-xs text-muted-foreground">
                Сканируйте код с экрана. Сканер должен завершать ввод Enter или Tab. Для ТМ с кириллицей используется QR
                (UTF-8).
            </p>
            {sections.map((section) => (
                <section key={section.title} className="mb-5">
                    <h3 className="mb-3 font-semibold">{section.title}</h3>
                    {section.items.length === 0 && <p>Транспортные места ещё не созданы</p>}
                    {section.items.map((item) => (
                        <article data-reference-entry key={item.barcode} className="mb-3 rounded-lg border p-3">
                            <p className="mb-2 font-medium">{item.name}</p>
                            <div className="overflow-x-auto rounded bg-white text-black">
                                <img
                                    className="block max-w-none"
                                    src={createBarcodeImage(item.barcode)}
                                    alt={`Штрихкод ${item.barcode}`}
                                />
                            </div>
                            <p className="mt-2 font-mono">{item.barcode}</p>
                            <p className="text-xs text-muted-foreground">
                                {/[^\x20-\x7e]/.test(item.barcode) ? 'QR · UTF-8' : 'Code 128'}
                            </p>
                        </article>
                    ))}
                </section>
            ))}
        </div>
    );
};

type KeyboardReferenceProps = { rows: ReturnType<typeof createKeyboardReference> };

export const KeyboardReference = (props: KeyboardReferenceProps) => {
    const { rows } = props;

    return (
        <div data-reference-content="keyboard">
            <section className="mb-5">
                <h3 className="mb-3 font-semibold">Правила ввода</h3>
                {keyboardRules.map((rule) => (
                    <p key={rule} className="mb-2 text-sm">
                        {rule}
                    </p>
                ))}
            </section>
            <h3 className="mb-3 font-semibold">Клавиши и действия</h3>
            {rows.map((row) => (
                <article data-reference-entry key={row.id} className="mb-3 rounded-lg border p-3">
                    <p className="font-medium">
                        {row.label} — <kbd>{row.key}</kbd>
                    </p>
                    <p className="mt-1 text-sm">{row.description}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{row.status}</p>
                    {row.barcode && (
                        <div className="mt-2 overflow-x-auto rounded bg-white text-black">
                            <img
                                className="block max-w-none"
                                src={createBarcodeImage(row.barcode)}
                                alt={`Штрихкод команды ${row.label}: ${row.barcode}`}
                            />
                            <p className="px-3 pb-2 font-mono">{row.barcode}</p>
                        </div>
                    )}
                </article>
            ))}
            <h3 className="mb-3 font-semibold">Команды сканера CMD:*</h3>
            {createCommandReference().map((item) => (
                <article data-reference-entry key={item.barcode} className="mb-2">
                    <p>
                        <code>{item.barcode}</code> — {item.name}
                    </p>
                    <div className="mt-2 overflow-x-auto rounded bg-white text-black">
                        <img
                            className="block max-w-none"
                            src={createBarcodeImage(item.barcode)}
                            alt={`Штрихкод ${item.barcode}`}
                        />
                    </div>
                </article>
            ))}
        </div>
    );
};
