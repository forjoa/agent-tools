# agent-tools

[![CI](https://github.com/forjoa/agent-tools/actions/workflows/ci.yml/badge.svg)](https://github.com/forjoa/agent-tools/actions/workflows/ci.yml)

Define LLM agent tools **once with zod** and get both halves of tool use right: the JSON Schema you send to the model
and a safe executor for the calls it sends back.

## Install

```bash
npm i github:forjoa/agent-tools
```

Ships compiled ESM with type declarations (`dist/`), so it works in plain Node 18+ as well as Vite, Next.js,
Expo/Metro and Bun. No install scripts run. Try it in the [playground](https://llm-toolkit-playground.vercel.app).

```ts
import { z } from "zod";
import { defineTool, runToolCalls, toSpecs } from "agent-tools";

const getWeather = defineTool({
  name: "get_weather",
  description: "Current weather for a city",
  input: z.object({ city: z.string().describe("City name"), unit: z.enum(["c", "f"]).default("c") }),
  timeoutMs: 5000,
  run: async ({ city, unit }, { signal }) => fetchWeather(city, unit, signal),
});

const res = await client.messages.create({ model, max_tokens, messages, tools: toSpecs([getWeather]) });
const calls = res.content.filter((b) => b.type === "tool_use");
messages.push({ role: "assistant", content: res.content });
messages.push({ role: "user", content: await runToolCalls([getWeather], calls) }); // all results in one turn
```

- `toSpecs` emits Messages API tool specs from the zod **input** schema (fields with defaults are optional), checks
  names and duplicates, strips `$schema`
- `runToolCalls` runs one turn's calls in parallel and returns `tool_result` blocks **in the model's order**
- Unknown tool, invalid input (with field paths), thrown errors and timeouts become `is_error` results the model can
  read and recover from, never an exception that kills the loop
- Per-tool timeouts and caller cancellation through `AbortSignal`, passed to your tool
- `onCall` hook for latency/success metrics

TypeScript, zod 4, Vitest. MIT.
