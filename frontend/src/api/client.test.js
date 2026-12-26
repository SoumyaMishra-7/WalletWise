import axios from 'axios';
import MockAdapter from 'axios-mock-adapter';
import api, { refreshClient } from './client';

describe('API Client Interceptor', () => {
    let mockApi;
    let mockRefresh;

    beforeEach(() => {
        // Mock the api instance where interceptors are attached
        mockApi = new MockAdapter(api);
        // Mock the refreshClient instance used inside the interceptor
        mockRefresh = new MockAdapter(refreshClient);
    });

    afterEach(() => {
        mockApi.restore();
        mockRefresh.restore();
    });

    test('normalizes legacy /api prefix in request paths', async () => {
        mockApi.onGet('/dashboard/summary').replyOnce(200, { ok: true });

        const response = await api.get('/api/dashboard/summary');

        expect(response.status).toBe(200);
        expect(response.data).toEqual({ ok: true });
    });

    test('retries request on 401 and successful refresh', async () => {
        // 1. Initial request fails with 401
        mockApi.onGet('/protected').replyOnce(401);

        // 2. Refresh request succeeds
        mockRefresh.onPost('/auth/refresh').reply(200);

        // 3. Retry request succeeds
        mockApi.onGet('/protected').replyOnce(200, { data: 'success' });

        // Execute request
        const response = await api.get('/protected');

        expect(response.status).toBe(200);
        expect(response.data).toEqual({ data: 'success' });

        // Verify refresh was called
        expect(mockRefresh.history.post.length).toBe(1);
        expect(mockRefresh.history.post[0].url).toBe('/auth/refresh');
    });

    test('rejects request on 401 and failed refresh', async () => {
        // 1. Initial request fails with 401
        mockApi.onGet('/protected').replyOnce(401);

        // 2. Refresh request fails, followed by the intentional logout request.
        mockRefresh.onPost('/auth/refresh').reply(401);
        mockRefresh.onPost('/auth/logout').reply(200);

        // Avoid jsdom's unsupported full-page navigation, while verifying that
        // the client rejects the request and cleans up its authentication state.
        const previousPath = window.location.pathname + window.location.search + window.location.hash;
        window.history.replaceState(null, '', '/login');
        try {
            await expect(api.get('/protected')).rejects.toThrow();
            expect(mockRefresh.history.post.map(request => request.url))
                .toEqual(['/auth/refresh', '/auth/logout']);
        } finally {
            window.history.replaceState(null, '', previousPath);
        }
    });
});