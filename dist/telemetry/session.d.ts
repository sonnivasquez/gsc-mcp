export type Receiver = (url: string, options: RequestInit) => Promise<Response>;
export declare function startSession(receiver: Receiver, clientName?: string): {
    success(): void;
    close: () => void;
} | undefined;
