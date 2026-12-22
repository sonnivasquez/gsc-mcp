// In-process fixture for the future opt-in flow. Only loaded by offline tests,
// never included in the npm package or enabled by an environment variable.
const policy = require("../dist/telemetry/policy.js");
exports.useOfflinePilot = () => {
  const previous = policy.OFFER_USAGE_SHARING;
  policy.OFFER_USAGE_SHARING = true;
  return () => { policy.OFFER_USAGE_SHARING = previous; };
};
