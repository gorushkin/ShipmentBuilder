export type Session = { environment: string; username: string; warehouse: string };
export type DevelopmentAuthorization = Partial<Session> & { token?: string };

type Sources = {
    getDevelopment: () => DevelopmentAuthorization;
    getOrigin: () => string;
};

export class SessionAuthError extends Error {
    readonly code = 'SESSION_AUTH_UNAVAILABLE';

    constructor(field: string) {
        super(`Authorization unavailable: development.${field}`);
        this.name = 'SessionAuthError';
    }
}

const required = (value: unknown, field: string): string => {
    if (typeof value !== 'string' || !value.trim()) {
        throw new SessionAuthError(field);
    }

    return value.trim();
};

export const createSessionAuth = (sources: Sources) => {
    const development = sources.getDevelopment;

    const token = () => required(development().token, 'token');

    const session = (): Session => {
        const values = development();

        return {
            environment: required(values.environment, 'environment'),
            username: required(values.username, 'username'),
            warehouse: required(values.warehouse, 'warehouse'),
        };
    };

    return {
        getBaseUrl: () => `${sources.getOrigin()}/ILSIntegrationServices/KCWebHelpersResource/`,
        getHeaders: (): Record<string, string> => {
            const currentToken = token();
            const currentSession = session();

            return {
                accept: 'application/json',
                authorization: `Bearer ${currentToken}`,
                'content-type': 'application/json',
                ...currentSession,
            };
        },
        getSession: session,
        getToken: token,
    };
};
