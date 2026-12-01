import { sessionAuth } from '@/services/session-auth';

import { createApiClient } from './client';

export { ApiError } from './client';

export const api = createApiClient(sessionAuth, (...args) => fetch(...args));
