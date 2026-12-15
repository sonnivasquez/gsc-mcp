export type CapabilityKind = "read" | "write" | "fetch" | "local";
export declare const MAX_REPORT_SITES = 5;
export declare const MAX_IMAGE_DOWNLOADS = 100;
export declare const MAX_IMAGE_ROWS_PER_PAGE = 200;
export interface CapabilityInfo {
    name: string;
    description: string;
    kind: CapabilityKind;
}
export declare const CANONICAL_TOOLS: CapabilityInfo[];
