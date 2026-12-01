import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import App from '@/App';

import { ApplicationContext, createApplicationEnvironment } from './environment';
import { KeyboardRoot } from './keyboard-root';

export function mountApplication(surface: HTMLElement) {
    surface.classList.add('shipment-builder-app');
    surface.tabIndex = -1;
    const portal = document.createElement('div');
    portal.className = 'shipment-builder-app shipment-builder-portals';
    document.body.append(portal);
    const environment = createApplicationEnvironment(surface, portal);
    const root = createRoot(surface);
    root.render(
        <StrictMode>
            <ApplicationContext value={environment}>
                <KeyboardRoot>
                    <App />
                </KeyboardRoot>
            </ApplicationContext>
        </StrictMode>
    );
    return () => {
        root.unmount();
        environment.runtime.dispose();
        portal.remove();
    };
}
