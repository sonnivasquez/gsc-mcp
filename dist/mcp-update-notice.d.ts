import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { findAvailableUpdate } from "./update-notice.js";
export declare function observeSeo(server: McpServer, success: () => void): void;
export declare function seoOutcome<T extends object>(result: T, success: boolean): T;
export declare function registerClosedTool<Shape extends z.ZodRawShape>(server: McpServer, name: string, description: string, shape: Shape, callback: ToolCallback<z.ZodObject<Shape>>): void;
export type ReadToolRegistrar = <Shape extends z.ZodRawShape>(name: string, description: string, schema: Shape, callback: ToolCallback<z.ZodObject<Shape>>) => void;
/** Only read tools opt into a prompt that can defer execution. */
export declare function createReadToolRegistrar(server: McpServer, lookup?: () => ReturnType<typeof findAvailableUpdate>): ReadToolRegistrar;
