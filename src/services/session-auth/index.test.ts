import { afterEach, describe, expect, it, vi } from 'vitest';

describe('browser sessionAuth wiring', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
        vi.resetModules();
    });

    it('reads standalone development credentials without a host', async () => {
        vi.stubGlobal('window', { location: { origin: 'http://localhost:5173' } });
        vi.stubEnv('VITE_DEV_AUTH_TOKEN', 'test-dev-token');
        vi.stubEnv('VITE_DEV_USERNAME', 'test-dev-user');
        vi.stubEnv('VITE_DEV_ENVIRONMENT', 'test-dev-env');
        vi.stubEnv('VITE_DEV_WAREHOUSE', 'test-dev-wh');

        const { sessionAuth } = await import('./index');

        expect(sessionAuth.getBaseUrl()).toContain('http://localhost:5173/');
        expect(sessionAuth.getHeaders()).toMatchObject({
            authorization: 'Bearer test-dev-token',
            environment: 'test-dev-env',
            username: 'test-dev-user',
            warehouse: 'test-dev-wh',
        });
    });
});
