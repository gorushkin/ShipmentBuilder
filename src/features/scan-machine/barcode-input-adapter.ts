import { BarcodeResolver } from './barcode-resolver';
import type { ResolvedScanEvent } from './events';

interface ScanReceiver {
    barcodeUnknown(reason?: 'ambiguous' | 'unknown'): void;
    send(event: ResolvedScanEvent): void;
}

export class BarcodeInputAdapter {
    private readonly resolver: BarcodeResolver;
    private readonly receiver: ScanReceiver;

    constructor(resolver: BarcodeResolver, receiver: ScanReceiver) {
        this.resolver = resolver;
        this.receiver = receiver;
    }

    submit(rawValue: string): void {
        const resolution = this.resolver.resolve(rawValue);
        if (resolution.kind !== 'resolved') {
            this.receiver.barcodeUnknown(resolution.kind);
            return;
        }
        this.receiver.send(resolution.event);
    }
}
