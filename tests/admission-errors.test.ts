import { describe, expect, it } from "vitest";
import {
  GENERIC_ADMISSION_SUBMISSION_ERROR,
  getSafeAdmissionSubmissionError,
} from "@/lib/admission-errors";

describe("safe admission submission errors", () => {
  it("explains that an existing application is already waiting for Admin review", () => {
    expect(
      getSafeAdmissionSubmissionError("An admission application is already pending review."),
    ).toContain("already have an application waiting");
  });

  it("gives a safe message for an institution that is not accepting applications", () => {
    expect(
      getSafeAdmissionSubmissionError(
        "This institution is not accepting student applications yet.",
      ),
    ).toContain("not accepting student applications");
  });

  it("explains when the admission RPC is missing from the configured database", () => {
    const message = getSafeAdmissionSubmissionError(
      "Could not find the function public.submit_admission_request in the schema cache",
      "PGRST202",
    );
    expect(message).toContain("admission service is not configured");
    expect(message).not.toContain("schema cache");
  });

  it("explains permission errors without exposing internal details", () => {
    const message = getSafeAdmissionSubmissionError("internal permission policy detail", "42501");
    expect(message).toContain("Sign in again");
    expect(message).not.toContain("internal permission");
  });

  it("does not expose unknown database errors", () => {
    expect(getSafeAdmissionSubmissionError("SQLSTATE 42501: internal schema details")).toBe(
      GENERIC_ADMISSION_SUBMISSION_ERROR,
    );
  });
});
