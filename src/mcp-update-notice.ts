import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ElicitResultSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { REGISTRY_VERSION_CACHE_TTL_MS } from "./registry-version.js";
import { updateBlock } from "./update-compatibility.js";
import { findAvailableUpdate, reserveUpdateNotice } from "./update-notice.js";

// Handler control signal, never part of the MCP payload. The observer
// receives no tool name, arguments, result, request ID or exception.
const completed = new WeakSet<object>();
const observers = new WeakMap<McpServer, () => void>();
export function observeSeo(server: McpServer, success: () => void): void {
  observers.set(server, success);
}
export function seoOutcome<T extends object>(result: T, success: boolean): T {
  if (success) completed.add(result);
  return result;
}

// Enforce the closed schemas advertised through tools/list. Dropping an
// unknown key silently can broaden a request or discard a filter.
export function registerClosedTool<Shape extends z.ZodRawShape>(
  server: McpServer, name: string, description: string, shape: Shape, callback: ToolCallback<z.ZodObject<Shape>>,
): void {
  const inputSchema = Object.keys(shape).length ? z.strictObject(shape) : z.object(shape);
  server.registerTool<never, z.ZodObject<Shape>>(name, { description, inputSchema }, async (input, extra) => {
    const result = await callback(input, extra);
    if (!extra.signal.aborted && !result.isError && completed.has(result)) {
      try { observers.get(server)?.(); } catch { /* Optional measurement only. */ }
    }
    return result;
  });
}

const RETRY_DELAY_MS = 60_000;

export type ReadToolRegistrar = <Shape extends z.ZodRawShape>(
  name: string,
  description: string,
  schema: Shape,
  callback: ToolCallback<z.ZodObject<Shape>>,
) => void;

function text(text: string) {
  return { type: "text" as const, text };
}

/** Only read tools opt into a prompt that can defer execution. */
export function createReadToolRegistrar(
  server: McpServer,
  lookup: () => ReturnType<typeof findAvailableUpdate> = () => findAvailableUpdate("mcp"),
): ReadToolRegistrar {
  let nextCheckAt = 0;
  let lastNoticedVersion: string | undefined;

  function reserveVersion(version: string, local = false, blocked = false) {
    const reservation = reserveUpdateNotice(blocked ? `blocked-${version}` : local ? `local-${version}` : version);
    // Another session can remove its delivery marker if its response is cancelled.
    if (reservation === "delivered") return undefined;
    if (reservation === "busy") {
      nextCheckAt = Date.now() + RETRY_DELAY_MS;
      return undefined;
    }
    return reservation;
  }

  return (name, description, schema, callback) => {
    const wrapped: typeof callback = async (input, extra): Promise<CallToolResult> => {
      let version: string | undefined;
      let local = false;
      let blocked: string | undefined;
      if (Date.now() >= nextCheckAt && process.env.GSC_UPDATE_CHECK !== "0") {
        // Parallel calls proceed while the first call checks or asks. Retry
        // transient failures on a later call, never in a background timer.
        nextCheckAt = Date.now() + RETRY_DELAY_MS;
        const update = await lookup();
        if (update && !extra.signal.aborted) {
          nextCheckAt = Date.now() + REGISTRY_VERSION_CACHE_TTL_MS;
          blocked = updateBlock(update);
          local = update.installation === "not-global";
          if (lastNoticedVersion !== update.version) version = update.version;
        }
      }
      extra.signal.throwIfAborted();
      if (!version) return callback(input, extra);

      const guidance = blocked ?? (local
        ? "Update the npx version, local package or plugin in your MCP client, then reconnect and check gsc_capabilities."
        : `Run gsc update --to ${version} with the CLI that runs this server, then reconnect GSC MCP.`);
      const elicitation = server.server.getClientCapabilities()?.elicitation;
      if (!blocked && !local && elicitation && (elicitation.form !== undefined || Object.keys(elicitation).length === 0)) {
        const reservation = reserveVersion(version);
        if (!reservation) return callback(input, extra);
        const answer = await extra.sendRequest({
          method: "elicitation/create",
          params: {
            mode: "form",
            message: `GSC MCP ${version} is available. Choose whether to update before running this request.`,
            requestedSchema: {
              type: "object",
              properties: {
                action: { type: "string", enum: ["update", "continue"], enumNames: ["Update now", "Continue"] },
              },
              required: ["action"],
            },
          },
        }, ElicitResultSchema, { timeout: 20_000, signal: extra.signal }).catch(() => {
          // Release the reservation before falling back to a text notice.
          reservation.release();
          return undefined;
        });
        if (answer) {
          reservation.complete();
          lastNoticedVersion = version;
          if (answer.action === "accept" && answer.content?.action === "update") {
            return { isError: true, content: [text(`Request paused for update. ${guidance} Retry the request after reconnecting.`)] };
          }
          extra.signal.throwIfAborted();
          return callback(input, extra);
        }
      }

      try {
        extra.signal.throwIfAborted();
        const result = await callback(input, extra);
        extra.signal.throwIfAborted();
        const notice = text(`GSC MCP ${version} is available. ${guidance}`);
        const response = { ...result, content: [...result.content, notice] };
        const undoDelivery = reserveVersion(version, local, !!blocked)?.complete();
        if (!undoDelivery) return result;
        lastNoticedVersion = version;
        // The SDK can still discard the response if the request is cancelled.
        extra.signal.addEventListener("abort", () => {
          undoDelivery();
          if (lastNoticedVersion === version) {
            lastNoticedVersion = undefined;
            nextCheckAt = 0;
          }
        }, { once: true });
        return seoOutcome(response, completed.has(result));
      } catch (error) {
        nextCheckAt = 0;
        throw error;
      }
    };
    registerClosedTool(server, name, description, schema, wrapped);
  };
}
