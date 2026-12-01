import { BinaryBitmap, HybridBinarizer, MultiFormatReader, RGBLuminanceSource } from '@zxing/library';
import { toBuffer } from 'bwip-js/node';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';

import { barcodeOptions, createBarcodeImage } from './barcode-image';
import { createBarcodeCatalog } from './reference-data';

it('decodes all catalog formats to exact scan values including Cyrillic transport places', async () => {
    const values = [
        ...createBarcodeCatalog().flatMap((section) => section.items.map((item) => item.barcode)),
        'ТМ-001',
    ];
    for (const value of values) {
        const image = PNG.sync.read(await toBuffer(barcodeOptions(value)));
        const pixels = new Uint8ClampedArray(image.width * image.height);
        for (let index = 0; index < pixels.length; index += 1) {
            pixels[index] = image.data[index * 4];
        }
        const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(pixels, image.width, image.height)));
        expect(new MultiFormatReader().decode(bitmap, new Map()).getText()).toBe(value);
        expect(createBarcodeImage(value)).toMatch(/^data:image\/svg\+xml/);
    }
});
