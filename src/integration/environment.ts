import { createContext, useContext } from 'react';

import { Toast } from '@base-ui/react/toast';

import { createShipmentRuntime } from '@/features/shipment-orchestrator/runtime';

const INITIAL_ORDER_ID = 'ORD-001';

export const createApplicationEnvironment = (surface: HTMLElement, portal: HTMLElement) => {
    const toastManager = Toast.createToastManager();
    const runtime = createShipmentRuntime({
        publish: (alert) => {
            toastManager.add({ title: alert.message, type: alert.type });
        },
    });

    void runtime.shipmentOrchestrator.loadOrder(INITIAL_ORDER_ID);

    return {
        owns: (node: Node | null) => Boolean(node && (surface.contains(node) || portal.contains(node))),
        portal,
        runtime,
        surface,
        toastManager,
    };
};

export const ApplicationContext = createContext<ReturnType<typeof createApplicationEnvironment> | null>(null);

export const useApplication = () => {
    const value = useContext(ApplicationContext);

    if (!value) {
        throw new Error('Application environment is missing');
    }

    return value;
};

export const useRuntime = () => {
    return useApplication().runtime;
};
