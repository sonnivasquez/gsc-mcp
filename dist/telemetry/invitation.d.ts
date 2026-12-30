export declare const privateBuild: boolean;
export declare const trial: {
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
export declare function invitation(client?: string): {
    key: string;
    scope: string;
} | undefined;
