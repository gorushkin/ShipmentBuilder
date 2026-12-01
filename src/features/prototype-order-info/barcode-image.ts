import { code128, drawingSVG, qrcode } from 'bwip-js/browser';

export const barcodeOptions = (value: string) => {
    const qr = /[^\x20-\x7e]/.test(value);

    return {
        backgroundcolor: 'FFFFFF',
        barcolor: '000000',
        bcid: qr ? 'qrcode' : 'code128',
        height: qr ? 20 : 8,
        padding: qr ? 4 : 12,
        paddingheight: 4,
        scale: qr ? 4 : 2,
        text: value,
    };
};

const cache = new Map<string, string>();

export const createBarcodeImage = (value: string) => {
    const existing = cache.get(value);
    if (existing) {
        return existing;
    }

    const options = barcodeOptions(value);
    const encoder = options.bcid === 'qrcode' ? qrcode : code128;
    const generated = encoder(options, drawingSVG());
    // SVG viewBox alone has no intrinsic pixel size in an HTML image.
    const svg = generated.replace(/viewBox="0 0 (\d+) (\d+)"/, 'width="$1" height="$2" viewBox="0 0 $1 $2"');
    const result = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    // Bound the cache across prototype sessions and changing transport places.
    if (cache.size >= 256) {
        cache.clear();
    }
    cache.set(value, result);

    return result;
};
