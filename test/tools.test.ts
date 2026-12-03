import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineTool, runToolCalls, toSpecs } from "../src/index.js";

const weather = defineTool({
  name: "get_weather",
  description: "Current weather for a city",
  input: z.object({ city: z.string().describe("City name"), unit: z.enum(["c", "f"]).default("c") }),
  run: ({ city, unit }) => ({ city, temp: unit === "c" ? 18 : 64 }),
});
const slow = defineTool({ name: "slow", description: "never ends", input: z.object({}), timeoutMs: 20, run: () => new Promise(() => {}) });
const broken = defineTool({ name: "broken", description: "throws", input: z.object({}), run: () => { throw new Error("db down"); } });

describe("toSpecs", () => {
  it("emits Messages API tool specs from zod schemas", () => {
    const [spec] = toSpecs([weather]);
    expect(spec).toMatchObject({
      name: "get_weather",
      description: "Current weather for a city",
      input_schema: { type: "object", properties: { city: { type: "string", description: "City name" }, unit: { enum: ["c", "f"] } }, required: ["city"] },
    });
    expect(spec!.input_schema).not.toHaveProperty("$schema");
  });

  it("rejects duplicate or invalid names and non-object inputs", () => {
    expect(() => toSpecs([weather, weather])).toThrow(/Duplicate/);
    expect(() => toSpecs([{ ...weather, name: "bad name" }])).toThrow(/Invalid tool name/);
    expect(() => toSpecs([{ ...weather, input: z.string() }])).toThrow(/z.object/);
  });
});

describe("runToolCalls", () => {
  it("runs calls in parallel, keeps order and turns failures into is_error results", async () => {
    const results = await runToolCalls([weather, slow, broken], [
      { id: "1", name: "get_weather", input: { city: "Madrid" } },
      { id: "2", name: "get_weather", input: { city: 42 } },
      { id: "3", name: "nope", input: {} },
      { id: "4", name: "slow", input: {} },
      { id: "5", name: "broken", input: {} },
    ]);
    expect(results.map((r) => r.tool_use_id)).toEqual(["1", "2", "3", "4", "5"]);
    expect(JSON.parse(results[0]!.content)).toEqual({ city: "Madrid", temp: 18 });
    expect(results[0]!.is_error).toBeUndefined();
    expect(results[1]).toMatchObject({ is_error: true, content: expect.stringMatching(/^Invalid input: city:/) });
    expect(results[2]!.content).toMatch(/Unknown tool "nope". Available: get_weather, slow, broken/);
    expect(results[3]!.content).toMatch(/timed out after 20 ms/);
    expect(results[4]!.content).toBe("Tool error: db down");
  });

  it("stops when the caller aborts", async () => {
    const ac = new AbortController();
    const pending = runToolCalls([{ ...slow, timeoutMs: 10_000 }], [{ id: "1", name: "slow", input: {} }], { signal: ac.signal });
    ac.abort(new Error("user cancelled"));
    expect((await pending)[0]!.content).toBe("Tool error: user cancelled");
  });
});
