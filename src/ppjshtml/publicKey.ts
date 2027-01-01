/** v0.6.0 Step 4: embedded public P-256 key for the .ppjs.html signed update channel.
 * Private half lives offline at ~/.spower/release-key.json (never in repo/CI).
 * Losing it orphans every shipped shell; rotation is a manual new download.
 */
export const DISTRIBUTION_PUBLIC_KEY: JsonWebKey = {
  "key_ops": [
    "verify"
  ],
  "ext": true,
  "kty": "EC",
  "x": "twDztUGPNaDuBqDGHh8K65vHct46jPsWsrP37P8HqTk",
  "y": "tyyzqmguZpqnFrkeWkhDRx5Aiq4MvqjXitEglwv67lQ",
  "crv": "P-256"
};
