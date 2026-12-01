import { config } from '@/config';

import { createSessionAuth } from './service';

export { SessionAuthError } from './service';
export type { Session } from './service';

export const sessionAuth = createSessionAuth({
    getDevelopment: () => config.developmentAuthorization,
    getOrigin: () => window.location.origin,
});
