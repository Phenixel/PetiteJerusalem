/**
 * App Check, watched before it is required (docs/feedback.md, "App Check").
 *
 * The apps already published send no App Check token: requiring one would cut
 * them off. `APP_CHECK_MODE=monitor` (functions/.env.<project>) logs, for each
 * call, whether a valid token came with it, so that the share of callers
 * without one can be read in the logs before anything is refused. Without the
 * variable, nothing is looked at. Nothing here ever refuses a call.
 */
import { logger } from "firebase-functions/v2";
import type { CallableRequest } from "firebase-functions/v2/https";

export type AppCheckMode = "off" | "monitor";
export type AppCheckVerdict = "valid" | "invalid" | "missing";

export function appCheckMode(value = process.env.APP_CHECK_MODE): AppCheckMode {
  return value === "monitor" ? "monitor" : "off";
}

/** `app` is only set by the SDK once it has verified the token. */
export function appCheckVerdict(request: {
  app?: unknown;
  rawRequest: { headers: Record<string, unknown> };
}): AppCheckVerdict {
  if (request.app) return "valid";
  return request.rawRequest.headers["x-firebase-appcheck"] ? "invalid" : "missing";
}

export function watchAppCheck(callable: string, request: CallableRequest<unknown>): void {
  if (appCheckMode() === "off") return;
  logger.info("appCheck", { callable, verdict: appCheckVerdict(request) });
}
