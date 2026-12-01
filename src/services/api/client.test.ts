import { describe, expect, it, vi } from 'vitest';

import { createApiClient } from './client';

const base = 'https://host.test/ILSIntegrationServices/KCWebHelpersResource/';

describe('API client', () => {
    it('uses the service URL, encoded query and fresh headers for every call', async () => {
        let token = 'first';
        const auth = { getBaseUrl: () => base, getHeaders: () => ({ authorization: token }) };
        const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response('true'));
        const client = createApiClient(auth, transport);
        expect(await client.get('Test', { query: { probe: 'a & б' } })).toEqual({
            data: true,
            status: 200,
        });
        const [url, options] = transport.mock.calls[0];
        expect(url instanceof URL ? url.href : url).toBe(`${base}Test?probe=a+%26+%D0%B1`);
        expect(options).toMatchObject({
            cache: 'no-store',
            headers: { authorization: 'first' },
            redirect: 'error',
        });
        token = 'second';
        transport.mockResolvedValue(new Response('true'));
        await client.get('Test');
        expect(transport.mock.calls[1][1]?.headers).toEqual({ authorization: 'second' });
        expect(transport).toHaveBeenCalledTimes(2);
    });

    it.each(['https://other.test/Test', '/Test', '../Test', '//other.test/Test', ''])(
        'rejects unsafe path %s',
        async (path) => {
            const transport = vi.fn<typeof fetch>();
            const client = createApiClient({ getBaseUrl: () => base, getHeaders: () => ({}) }, transport);
            await expect(client.get(path)).rejects.toThrow('относительный путь');
            expect(transport).not.toHaveBeenCalled();
        }
    );

    it('reports HTTP errors without leaking server body or retrying', async () => {
        const transport = vi.fn<typeof fetch>().mockResolvedValue(new Response('private details', { status: 409 }));
        const client = createApiClient({ getBaseUrl: () => base, getHeaders: () => ({}) }, transport);
        await expect(client.get('Test')).rejects.toMatchObject({
            message: 'Ошибка API: HTTP 409',
            status: 409,
        });
        expect(transport).toHaveBeenCalledTimes(1);
    });

    it('does not send a request when authorization is unavailable', async () => {
        const transport = vi.fn<typeof fetch>();
        const client = createApiClient(
            {
                getBaseUrl: () => base,
                getHeaders: () => {
                    throw new Error('missing session');
                },
            },
            transport
        );
        await expect(client.get('Test')).rejects.toThrow('missing session');
        expect(transport).not.toHaveBeenCalled();
    });

    it('handles empty and malformed successful responses', async () => {
        const transport = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(new Response(null, { status: 204 }))
            .mockResolvedValueOnce(new Response('<html>'));
        const client = createApiClient({ getBaseUrl: () => base, getHeaders: () => ({}) }, transport);
        expect(await client.get('Test')).toEqual({ data: null, status: 204 });
        await expect(client.get('Test')).rejects.toMatchObject({
            message: 'Некорректный JSON: HTTP 200',
            status: 200,
        });
    });
});
