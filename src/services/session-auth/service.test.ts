import { describe, expect, it } from 'vitest';

import { createSessionAuth, SessionAuthError } from './service';

const development = {
    environment: 'dev-env',
    token: 'dev-token',
    username: 'dev-user',
    warehouse: 'dev-wh',
};

describe('session authorization', () => {
    it('reads current development values', () => {
        let token = 'dev-token';
        const auth = createSessionAuth({
            getDevelopment: () => ({ ...development, token }),
            getOrigin: () => 'http://localhost:5173',
        });

        expect(auth.getHeaders()).toEqual({
            accept: 'application/json',
            authorization: 'Bearer dev-token',
            'content-type': 'application/json',
            environment: 'dev-env',
            username: 'dev-user',
            warehouse: 'dev-wh',
        });
        token = 'refreshed';
        expect(auth.getToken()).toBe('refreshed');
        expect(auth.getBaseUrl()).toBe('http://localhost:5173/ILSIntegrationServices/KCWebHelpersResource/');
    });

    it('reports missing values only on access', () => {
        const auth = createSessionAuth({
            getDevelopment: () => ({ ...development, token: '' }),
            getOrigin: () => '',
        });

        expect(auth.getSession().username).toBe('dev-user');
        expect(() => auth.getHeaders()).toThrow(SessionAuthError);
        expect(() => auth.getHeaders()).toThrow('development.token');
    });
});
