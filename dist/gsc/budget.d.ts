export interface RunOpts {
    timeoutMs?: number;
    signal?: AbortSignal;
    deadlineMs?: number;
}
export declare const MAX_OAUTH_RENEWALS = 3;
export declare class RequestBudget {
    private readonly maxAttempts;
    private used;
    private renewals;
    constructor(maxAttempts?: number);
    get attemptsUsed(): number;
    get oauthAttemptsUsed(): number;
    recordRenewal(): void;
    assertAvailable(): void;
    run<T>(fn: (attempt: number, signal: AbortSignal) => Promise<T>, opts?: RunOpts): Promise<T>;
}
