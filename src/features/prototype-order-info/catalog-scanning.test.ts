import { expect, it, vi } from 'vitest';

import { createShipmentRuntime } from '@/features/shipment-orchestrator/runtime';

import { createBarcodeCatalog } from './reference-data';

it('selects the matching source for every container and product code from the catalog through runtime input', async () => {
    const catalog = createBarcodeCatalog();

    for (const section of catalog.filter((item) => ['Контейнеры', 'Товары'].includes(item.title))) {
        for (const item of section.items) {
            const publish = vi.fn();
            const runtime = createShipmentRuntime({ publish });
            const workflow = runtime.shipmentOrchestrator;
            await workflow.loadOrder('ORD-001');
            let completion: Promise<void> | undefined;
            runtime.keyboard.onSequence((value) => {
                completion = workflow.scan(value);
                return completion;
            });

            runtime.keyboard.submit(item.barcode);
            await completion;

            expect(publish, item.barcode).not.toHaveBeenCalled();
            const data = workflow.data!;
            if (section.title === 'Контейнеры') {
                const container = data.containers.find((entity) => entity.scanBarcode === item.barcode)!;
                expect(workflow.sourceFilter).toEqual({ containerId: container.id, type: 'container' });
            } else {
                const product = data.products.find((entity) => entity.scanBarcode === item.barcode)!;
                expect(workflow.sourceFilter).toEqual({ productId: product.id, type: 'product' });
            }

            runtime.dispose();
        }
    }
});
