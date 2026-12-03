import { z } from "zod";

export interface ToolDef<S extends z.ZodType = z.ZodType, R = unknown> {
  name: string;
  description: string;
  input: S;
  run: (input: z.infer<S>, ctx: { signal: AbortSignal }) => Promise<R> | R;
  /** Per-call timeout in ms (default 15 s). */
  timeoutMs?: number;
}

export const defineTool = <S extends z.ZodType, R>(def: ToolDef<S, R>) => def;

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** Tool specs in the Messages API shape (`tools: [...]`). */
export function toSpecs(tools: ToolDef<any, any>[]): ToolSpec[] {
  const names = new Set<string>();
  return tools.map((t) => {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name)) throw new Error(`Invalid tool name: ${t.name}`);
    if (names.has(t.name)) throw new Error(`Duplicate tool name: ${t.name}`);
    names.add(t.name);
    const { $schema: _ignored, ...schema } = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
    if (schema.type !== "object") throw new Error(`Tool ${t.name}: input must be a z.object`);
    return { name: t.name, description: t.description, input_schema: schema };
  });
}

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
export async function runToolCalls(
  tools: ToolDef<any, any>[],
  calls: ToolUse[],
  { signal, onCall }: { signal?: AbortSignal; onCall?: (e: { name: string; ms: number; ok: boolean }) => void } = {},
): Promise<ToolResult[]> {
  const byName = new Map(tools.map((t) => [t.name, t]));
  return Promise.all(
    calls.map(async (call): Promise<ToolResult> => {
      const start = Date.now();
      const fail = (msg: string): ToolResult => {
        onCall?.({ name: call.name, ms: Date.now() - start, ok: false });
        return { type: "tool_result", tool_use_id: call.id, content: msg, is_error: true };
      };
      const tool = byName.get(call.name);
      if (!tool) return fail(`Unknown tool "${call.name}". Available: ${[...byName.keys()].join(", ")}`);
      const parsed = tool.input.safeParse(call.input);
      if (!parsed.success) {
        return fail(`Invalid input: ${parsed.error.issues.map((i: z.core.$ZodIssue) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
      }
      const timeout = AbortSignal.timeout(tool.timeoutMs ?? 15_000);
      const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
      try {
        const output = await Promise.race([
          Promise.resolve(tool.run(parsed.data, { signal: combined })),
          new Promise<never>((_, reject) => combined.addEventListener("abort", () => reject(combined.reason), { once: true })),
        ]);
        onCall?.({ name: call.name, ms: Date.now() - start, ok: true });
        return { type: "tool_result", tool_use_id: call.id, content: typeof output === "string" ? output : JSON.stringify(output) };
      } catch (err) {
        const e = err as Error;
        return fail(e?.name === "TimeoutError" ? `Tool "${call.name}" timed out after ${tool.timeoutMs ?? 15_000} ms` : `Tool error: ${e?.message ?? String(err)}`);
      }
    }),
  );
}
