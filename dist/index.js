import { z } from "zod";
export const defineTool = (def) => def;
/** Tool specs in the Messages API shape (`tools: [...]`). */
export function toSpecs(tools) {
    const names = new Set();
    return tools.map((t) => {
        if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name))
            throw new Error(`Invalid tool name: ${t.name}`);
        if (names.has(t.name))
            throw new Error(`Duplicate tool name: ${t.name}`);
        names.add(t.name);
        const { $schema: _ignored, ...schema } = z.toJSONSchema(t.input, { io: "input" });
        if (schema.type !== "object")
            throw new Error(`Tool ${t.name}: input must be a z.object`);
        return { name: t.name, description: t.description, input_schema: schema };
    });
}
/**
 * Runs the tool calls of one assistant turn in parallel and returns tool_result blocks in
 * the same order, ready to send back in a single user message. Unknown tools, invalid input,
 * thrown errors and timeouts become `is_error` results the model can read and recover from.
 */
export async function runToolCalls(tools, calls, { signal, onCall } = {}) {
    const byName = new Map(tools.map((t) => [t.name, t]));
    return Promise.all(calls.map(async (call) => {
        const start = Date.now();
        const fail = (msg) => {
            onCall?.({ name: call.name, ms: Date.now() - start, ok: false });
            return { type: "tool_result", tool_use_id: call.id, content: msg, is_error: true };
        };
        const tool = byName.get(call.name);
        if (!tool)
            return fail(`Unknown tool "${call.name}". Available: ${[...byName.keys()].join(", ")}`);
        const parsed = tool.input.safeParse(call.input);
        if (!parsed.success) {
            return fail(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ")}`);
        }
        const timeout = AbortSignal.timeout(tool.timeoutMs ?? 15_000);
        const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
        try {
            const output = await Promise.race([
                Promise.resolve(tool.run(parsed.data, { signal: combined })),
                new Promise((_, reject) => combined.addEventListener("abort", () => reject(combined.reason), { once: true })),
            ]);
            onCall?.({ name: call.name, ms: Date.now() - start, ok: true });
            return { type: "tool_result", tool_use_id: call.id, content: typeof output === "string" ? output : JSON.stringify(output) };
        }
        catch (err) {
            const e = err;
            return fail(e?.name === "TimeoutError" ? `Tool "${call.name}" timed out after ${tool.timeoutMs ?? 15_000} ms` : `Tool error: ${e?.message ?? String(err)}`);
        }
    }));
}
//# sourceMappingURL=index.js.map