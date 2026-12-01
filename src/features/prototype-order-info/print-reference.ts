const printStyles = `
@page { size: A4; margin: 14mm; }
* { box-sizing: border-box; }
body { margin: 0; color: #000; background: #fff; font: 12px Arial, sans-serif; }
h1 { font-size: 21px; margin: 0 0 18px; }
h3 { font-size: 16px; margin: 18px 0 10px; break-after: avoid; }
p { margin: 5px 0; overflow-wrap: anywhere; }
[data-reference-entry] { break-inside: avoid; page-break-inside: avoid; border: 1px solid #bbb; padding: 10px; margin: 0 0 12px; }
img { display: block; max-width: none; }
kbd, code { font-family: monospace; }
`;

export const createReferencePrinter = () => {
    const windows = new Set<Window>();
    let disposed = false;

    const print = async (title: string, content: HTMLElement) => {
        const target = window.open('about:blank', '_blank', 'popup,width=900,height=800');
        if (!target) {
            throw new Error('Разрешите всплывающее окно для печати и повторите попытку.');
        }
        windows.add(target);

        try {
            const document = target.document;
            document.documentElement.lang = 'ru';
            document.title = title;
            const charset = document.createElement('meta');
            charset.setAttribute('charset', 'utf-8');
            const style = document.createElement('style');
            style.textContent = printStyles;
            document.head.replaceChildren(charset, style);
            const heading = document.createElement('h1');
            heading.textContent = title;
            const copy = content.cloneNode(true) as HTMLElement;
            for (const element of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
                element.removeAttribute('class');
                element.removeAttribute('id');
            }
            document.body.replaceChildren(heading, copy);

            await Promise.all([...document.images].map((image) => image.decode()));
            await document.fonts.ready;
            if (disposed || target.closed) {
                return;
            }

            target.addEventListener(
                'afterprint',
                () => {
                    target.close();
                    windows.delete(target);
                },
                { once: true }
            );
            target.focus();
            target.print();
        } catch (error) {
            target.close();
            windows.delete(target);
            throw error;
        }
    };

    const dispose = () => {
        disposed = true;
        for (const target of windows) {
            target.close();
        }
        windows.clear();
    };

    return { dispose, print };
};
