/**
 * Stands in for the usage reporting chunk of `@openuidev/lang-core` (see next.config.ts): no address, no key, never
 * on. That chunk exports by one letter; noOpenUiTelemetry.test.ts fails when the package asks for another.
 */
const off = () => false;
export {
  off as a, // isTelemetryDisabled
  off as i, // isRuntimeTelemetryEnabled
  off as o, // isTruthyEnv
};
export const c = () => ({ id: null, isCI: false }); // detectCI
export const r = () => ({ apiKey: "", captureUrl: "" }); // getPostHogConfig
export const s = (value: string) => value; // normalizeProjectIdentity
export const n = 0; // TELEMETRY_REQUEST_TIMEOUT_MS
export const t = ""; // PROJECT_ID_SALT
