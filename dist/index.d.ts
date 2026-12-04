import { z } from "zod";
export interface ToolDef<S extends z.ZodType = z.ZodType, R = unknown> {
    name: string;
    description: string;
    input: S;
    run: (input: z.infer<S>, ctx: {
        signal: AbortSignal;
    }) => Promise<R> | R;
    /** Per-call timeout in ms (default 15 s). */
    timeoutMs?: number;
}
export declare const defineTool: <S extends z.ZodType, R>(def: ToolDef<S, R>) => ToolDef<S, R>;
export interface ToolSpec {
    name: string;
    description: string;
    input_schema: Record<string, unknown>;
}
/** Tool specs in the Messages API shape (`tools: [...]`). */
export declare function toSpecs(tools: ToolDef<any, any>[]): ToolSpec[];
export interface ToolUse {
    id: string;
    name: string;
    input: unknown;
}
export interface ToolResult {
    type: "tool_result";
    tool_use_id: string;
    content: string;
    is_error?: true;
}
/**
 * Runs the tool calls of one assistant turn in parallel and returns tool_result blocks in
 * the same order, ready to send back in a single user message. Unknown tools, invalid input,
 * thrown errors and timeouts become `is_error` results the model can read and recover from.
 */
export declare function runToolCalls(tools: ToolDef<any, any>[], calls: ToolUse[], { signal, onCall }?: {
    signal?: AbortSignal;
    onCall?: (e: {
        name: string;
        ms: number;
        ok: boolean;
    }) => void;
}): Promise<ToolResult[]>;
