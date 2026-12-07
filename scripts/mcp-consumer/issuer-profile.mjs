import { requireOAuthProfile } from "./oauth-profiles.mjs";
import { ConsumerFailure, check } from "./support.mjs";

const headerKeys = ["alg", "typ"];
const claimKeys = ["aud", "client_id", "exp", "iat", "iss", "jti", "nbf", "scope", "sub"];
const principalUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function objectSegment(segment) {
  const bytes = Buffer.from(segment, "base64url");
  check(bytes.toString("base64url") === segment, "AUTHORIZATION");
  let text;
  let value;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof TypeError) throw new ConsumerFailure("AUTHORIZATION");
    throw error;
  }
  check(value !== null && typeof value === "object" && !Array.isArray(value), "AUTHORIZATION");

  // JSON.parse collapses duplicate names, including escaped claim/header names.
  const tokens = text.match(/"(?:\\[\s\S]|[^"\\])*"|[{}\[\]:,]/g);
  const names = new Set();
  let depth = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === "{" || token === "[") depth++;
    else if (token === "}" || token === "]") depth--;
    else if (depth === 1 && token.startsWith('"') && tokens[index + 1] === ":") {
      const name = JSON.parse(token);
      check(!names.has(name), "AUTHORIZATION");
      names.add(name);
    }
  }
  return value;
}

/** Test-only decoded wire assertions; signature and live authority validation remain server-side. */
export function assertIssuedTokenProfile({
  accessToken, responseScope, issuer, resource, protocolClientId, profile = "reader",
}) {
  const expected = requireOAuthProfile(profile);
  check(
    [issuer, resource, protocolClientId].every(value => typeof value === "string"
      && value.length > 0 && Buffer.byteLength(value) <= 2048),
    "BACKEND_CONTRACT",
  );
  check(typeof accessToken === "string" && Buffer.byteLength(accessToken) <= 16384, "AUTHORIZATION");
  const segments = accessToken.split(".");
  check(segments.length === 3 && segments.every(segment => /^[A-Za-z0-9_-]+$/.test(segment)), "AUTHORIZATION");
  check(Buffer.from(segments[2], "base64url").toString("base64url") === segments[2], "AUTHORIZATION");
  const header = objectSegment(segments[0]);
  const claims = objectSegment(segments[1]);
  check(Object.keys(header).length === headerKeys.length && headerKeys.every(name => Object.hasOwn(header, name))
    && header.typ === "at+jwt" && header.alg === "RS256", "AUTHORIZATION");
  check(Object.keys(claims).length === claimKeys.length && claimKeys.every(name => Object.hasOwn(claims, name)), "AUTHORIZATION");
  check(typeof claims.sub === "string" && claims.sub.length === 36 && principalUuid.test(claims.sub)
    && typeof claims.jti === "string" && claims.jti.length === 80 && /^[0-9a-f]{80}$/.test(claims.jti), "AUTHORIZATION");
  check(
    typeof claims.aud === "string" && claims.aud === resource
      && typeof claims.client_id === "string" && claims.client_id === protocolClientId
      && typeof claims.iss === "string" && claims.iss === issuer,
    "AUTHORIZATION",
  );
  check(
    ["iat", "nbf", "exp"].every(name => Number.isSafeInteger(claims[name]) && claims[name] >= 0)
      && claims.iat < claims.exp && claims.nbf < claims.exp,
    "AUTHORIZATION",
  );
  check(
    !Object.hasOwn(claims, "scopes") && typeof claims.scope === "string"
      && typeof responseScope === "string" && claims.scope === responseScope,
    "AUTHORIZATION",
  );
  const scopes = claims.scope.split(" ");
  check(
    scopes.length === expected.scopes.length && new Set(scopes).size === scopes.length
      && scopes.every(scope => expected.scopes.includes(scope)),
    "AUTHORIZATION",
  );
  return Object.freeze({
    jwt_audience: "configured-resource-string",
    jwt_client_id: "exact-registered-protocol-id",
    jwt_issuer: "exact-configured-issuer",
    jwt_typ: "at+jwt",
    jwt_alg: "RS256",
    jwt_dates: "integer-numericdate",
    jwt_scope: "standard-string-and-response-match",
    jwt_assertion: "decoded-wire-profile-only",
  });
}
