import { describe, expect, it } from "vite-plus/test";

import { browseCallLabel } from "./browse.logic";

const label = (input: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
  browseCallLabel({
    type: "dynamic_tool",
    toolName: "browse",
    status: "completed",
    nativeItemRef: { driver: "pi" },
    input,
    ...extra,
  } as never);

describe("browseCallLabel", () => {
  it.each([
    [{ action: "open", url: "http://localhost:3000/settings" }, "Opened localhost:3000"],
    [{ action: "tab_new", url: "https://github.com/edlsh" }, "Opened github.com in a new tab"],
    [{ action: "tab_new" }, "Opened a new tab"],
    [{ action: "wait", durationMs: 2_000 }, "Waited 2s"],
    [{ action: "wait", durationMs: 350 }, "Waited 350ms"],
    [{ action: "wait", loadState: "networkidle" }, "Waited for the page to load"],
    [
      { action: "wait", selector: '[role="dialog"]', state: "hidden" },
      "Waited for a dialog to go away",
    ],
    [{ action: "press", key: "Control+Enter" }, "Pressed Control+Enter"],
    [{ action: "batch", steps: [{}, {}, {}, {}, {}] }, "Ran 5 steps"],
    [{ action: "snapshot", find: "x" }, "Read the page"],
    [{ action: "something_new" }, undefined],
  ])("%j → %s", (input, expected) => {
    expect(label(input)).toBe(expected);
  });

  it.each([
    ["text=Create", '"Create"'],
    ['button[aria-label="Close"]', '"Close"'],
    ['[role="dialog"] button[aria-label^="Manage"]', '"Manage"'],
    ['xpath=//*[@role="dialog"]//button[normalize-space(.)="Deactivate"]', '"Deactivate"'],
    ['xpath=(//button[normalize-space(.)="Configure"])[2]', '"Configure"'],
    ["xpath=//*[@role='tab'][contains(.,'Access requests')]", '"Access requests"'],
    ['[role="option"][data-pi-target="1"]', "an option"],
    ['[role="dialog"] button.primary', "an element"],
    ["e34", "an element"],
    ["@s1:0-24", "an element"],
  ])("names the element of %s", (selector, name) => {
    expect(label({ action: "click", selector })).toBe(`Clicked ${name}`);
  });

  it("prefers the model's own description of the element", () => {
    expect(label({ action: "fill", selector: "#email", value: "x" })).toBe("Filled in a field");
    expect(label({ action: "fill", target: "email address field", value: "me@example.com" })).toBe(
      'Filled in "email address field"',
    );
  });

  it("says when a step is still running or failed", () => {
    const input = { action: "click", selector: "text=Save" };
    expect(label(input, { status: "running" })).toBe('Clicking "Save"');
    expect(label(input, { status: "failed" })).toBe('Failed to click "Save"');
    expect(label(input, { status: "cancelled" })).toBe('Click "Save"');
  });

  it.each([
    { action: "fill", selector: 'input[placeholder="Password"]', value: "s3cret" },
    { action: "fill", selector: 'input[value="s3cret"]', value: "s3cret" },
    { action: "select", selector: "#plan", values: ["s3cret"] },
    { action: "open", url: "https://user:s3cret@example.com/reset/s3cret?token=s3cret#s3cret" },
    { action: "open", url: "s3cret" },
    { action: "tab_new", url: "https://example.com/?code=s3cret" },
    { action: "click", selector: 'a[href="/login?token=s3cret"]' },
    { action: "evaluate", script: "login('s3cret')" },
    { action: "upload", selector: "#file", file: { name: "s3cret.pem", base64: "s3cret" } },
    { action: "snapshot", find: "s3cret" },
    { action: "batch", steps: [{ action: "fill", selector: "#a", value: "s3cret" }] },
    { action: "cookie_import", domains: ["s3cret.example"] },
  ])("keeps values, scripts and addresses out of the label: %j", (input) => {
    for (const status of ["running", "completed", "failed"]) {
      const text = label(input, { status });
      expect(text).toBeDefined();
      expect(text).not.toContain("s3cret");
    }
  });

  it("does not reveal text typed one key at a time", () => {
    expect(label({ action: "press", key: "s" })).toBe("Pressed a key");
    expect(label({ action: "press", key: "Shift+S" })).toBe("Pressed a key");
  });

  it("leaves other agents' tools alone", () => {
    expect(label({ action: "reload" }, { nativeItemRef: { driver: "codex" } })).toBeUndefined();
  });
});
