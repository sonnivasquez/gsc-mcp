export declare function parseTrial(raw: string): {
    from: number;
    until: number;
    seats: [{
        client: "cursor" | "codex" | "opencode" | "claude_desktop" | "claude_code" | "vscode";
        digest: string;
        revoked: boolean;
    }, {
        client: "cursor" | "codex" | "opencode" | "claude_desktop" | "claude_code" | "vscode";
        digest: string;
        revoked: boolean;
    }];
} | undefined;
export type Trial = NonNullable<ReturnType<typeof parseTrial>>;
export declare function openAt(trial: Trial, now: number): boolean;
