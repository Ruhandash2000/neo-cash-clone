import { describe, it, expect } from "vitest";
import { renderErrorPage } from "../src/lib/error-page";

describe("renderErrorPage", () => {
  it("returns an HTML string containing essential error messaging", () => {
    const html = renderErrorPage();
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("This page didn't load");
    expect(html).toContain("location.reload()");
    expect(html).toContain('href="/"');
  });
});
