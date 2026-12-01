export const commandBarcodes = {
    'CMD:ALL': 'transfer-filtered',
    'CMD:CANCEL': 'cancel',
    'CMD:CONTAINER': 'transfer-container',
    'CMD:LINE': 'transfer-source-line',
    'CMD:NEXT': 'transfer-next-product-line',
    'CMD:PRODUCT': 'transfer-product',
    'CMD:QTY': 'request-transfer-quantity',
    'CMD:RETURN': 'return-product',
    'CMD:RETURN-ALL': 'return-transport-place',
    'CMD:RETURN-QTY': 'request-return-quantity',
} as const;

type ShipmentCommandId = (typeof commandBarcodes)[keyof typeof commandBarcodes];

export class ShipmentCommand {
    readonly id: ShipmentCommandId;

    private constructor(id: ShipmentCommandId) {
        this.id = id;
        Object.freeze(this);
    }

    static cancel(): ShipmentCommand {
        return new ShipmentCommand('cancel');
    }

    get isCancel(): boolean {
        return this.id === 'cancel';
    }

    static transferFiltered(): ShipmentCommand {
        return new ShipmentCommand('transfer-filtered');
    }

    get isFilteredTransfer(): boolean {
        return this.id === 'transfer-filtered';
    }

    static transferContainer(): ShipmentCommand {
        return new ShipmentCommand('transfer-container');
    }

    get isContainerTransfer(): boolean {
        return this.id === 'transfer-container';
    }

    static transferSourceLine(): ShipmentCommand {
        return new ShipmentCommand('transfer-source-line');
    }

    get isSourceLineTransfer(): boolean {
        return this.id === 'transfer-source-line';
    }

    static transferNextProductLine(): ShipmentCommand {
        return new ShipmentCommand('transfer-next-product-line');
    }

    get isNextProductLineTransfer(): boolean {
        return this.id === 'transfer-next-product-line';
    }

    static transferProduct(): ShipmentCommand {
        return new ShipmentCommand('transfer-product');
    }

    get isProductTransfer(): boolean {
        return this.id === 'transfer-product';
    }

    static requestTransferQuantity(): ShipmentCommand {
        return new ShipmentCommand('request-transfer-quantity');
    }

    get isQuantityTransfer(): boolean {
        return this.id === 'request-transfer-quantity';
    }

    static returnProduct(): ShipmentCommand {
        return new ShipmentCommand('return-product');
    }

    get isReturnProduct(): boolean {
        return this.id === 'return-product';
    }

    static returnTransportPlace(): ShipmentCommand {
        return new ShipmentCommand('return-transport-place');
    }

    get isWholePlaceReturn(): boolean {
        return this.id === 'return-transport-place';
    }

    static requestReturnQuantity(): ShipmentCommand {
        return new ShipmentCommand('request-return-quantity');
    }

    get isQuantityReturn(): boolean {
        return this.id === 'request-return-quantity';
    }

    get isReturn(): boolean {
        return this.isReturnProduct || this.isWholePlaceReturn || this.isQuantityReturn;
    }

    static fromBarcode(value: string): ShipmentCommand | null {
        const code = value.trim().toUpperCase();
        const id = Object.entries(commandBarcodes).find(([barcode]) => barcode === code)?.[1];

        if (!id) {
            return null;
        }

        return new ShipmentCommand(id);
    }
}

export const resolveCommand = (value: string): ShipmentCommand | null => ShipmentCommand.fromBarcode(value);
