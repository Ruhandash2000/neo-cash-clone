const SAFE_ADMISSION_ERRORS: ReadonlyArray<readonly [string, string]> = [
  [
    "An admission application is already pending review.",
    "You already have an application waiting for this institution's Admin. Please wait for the decision.",
  ],
  [
    "This student ID is already claimed.",
    "That registration number is already linked to another account. Check it or contact your institution.",
  ],
  [
    "This registration number needs institution review before it can be submitted.",
    "Your registration number needs manual review. Contact the institution Admin for help.",
  ],
  [
    "This institution is not accepting student applications yet.",
    "This institution is not accepting student applications right now.",
  ],
  [
    "Email must be confirmed before submitting an admission request.",
    "Confirm your account email before submitting an admission request.",
  ],
  [
    "You are already approved for an institution.",
    "This account is already approved at an institution. Sign in to continue.",
  ],
  [
    "Your account is already associated with another institution.",
    "This account is linked to another institution. Contact support if this is incorrect.",
  ],
  [
    "Staff accounts cannot submit student admission requests.",
    "Staff accounts cannot submit student admission requests.",
  ],
  ["Authentication required.", "Your session expired. Sign in and try again."],
  ["Select a valid institution.", "Select an institution from the list."],
  ["Enter a valid registration number.", "Enter a valid registration number."],
  ["Enter your full name.", "Enter your first and last name."],
  [
    "Student profile could not be found.",
    "Your student profile could not be loaded. Sign out and sign in again.",
  ],
  ["Student ID is required.", "Enter your registration number."],
];

export const GENERIC_ADMISSION_SUBMISSION_ERROR =
  "Your request could not be submitted. Please check your details and try again.";

export function getSafeAdmissionSubmissionError(message: string, code?: string): string {
  if (code === "PGRST202" || code === "42883") {
    return "The admission service is not configured for this database yet. Please contact Neo Cash support.";
  }
  if (code === "42501") {
    return "Your account could not submit this request. Sign in again and retry.";
  }
  if (code === "PGRST301" || message.includes("JWT")) {
    return "Your session expired. Sign in again and retry.";
  }
  if (message.includes("Failed to fetch") || message.includes("NetworkError")) {
    return "Network error while submitting. Check your internet connection and try again.";
  }
  return (
    SAFE_ADMISSION_ERRORS.find(([knownMessage]) => message.includes(knownMessage))?.[1] ??
    GENERIC_ADMISSION_SUBMISSION_ERROR
  );
}
