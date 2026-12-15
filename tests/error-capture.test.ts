import { describe, it, expect } from "vitest";
import { describeError } from "../src/lib/error-capture";

describe("Error Capture Formatting", () => {
  it("formats a basic Error object correctly", () => {
    const error = new Error("Test basic error");
    const formatted = describeError(error);
    expect(formatted).toContain("Test basic error");
    expect(formatted).toContain("Error: Test basic error");
  });

  it("handles string errors gracefully", () => {
    const error = "Just a string error";
    const formatted = describeError(error);
    expect(formatted).toBe("Just a string error");
  });

  it("handles non-error objects gracefully", () => {
    const error = { code: 500, message: "Internal Error" };
    const formatted = describeError(error);
    expect(formatted).toBe('{"code":500,"message":"Internal Error"}');
  });

  it("formats nested causes up to the depth limit", () => {
    const error1 = new Error("Root cause");
    const error2 = new Error("Intermediate cause", { cause: error1 });
    const error3 = new Error("Top level error", { cause: error2 });

    const formatted = describeError(error3);
    expect(formatted).toContain("Top level error");
    expect(formatted).toContain("caused by: Error: Intermediate cause");
    expect(formatted).toContain("caused by: Error: Root cause");
  });

  it("includes status or statusCode if present on the error object", () => {
    const error = new Error("Not Found");
    // @ts-expect-error manually attaching status for testing
    error.status = 404;
    const formatted = describeError(error);
    expect(formatted).toContain("(status 404)");
  });
});
