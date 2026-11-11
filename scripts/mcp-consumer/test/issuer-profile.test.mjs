import assert from "node:assert/strict";
import test from "node:test";
import { assertIssuedTokenProfile } from "../issuer-profile.mjs";
import { readerScope, submissionExportScope, submissionExportCancelScope } from "../oauth-profiles.mjs";
import { ConsumerFailure, privateFailure } from "../support.mjs";

const issuer = "https://localhost:45000";
const resource = `${issuer}/mcp`;
const protocolClientId = "00000000-0000-4000-8000-000000000001";
const claims = {
  iss: issuer, aud: resource, client_id: protocolClientId,
  iat: 1800000000, nbf: 1800000000, exp: 1800000300, scope: readerScope,
  sub: "00000000-0000-4000-8000-000000000002", jti: "a".repeat(80),
};
const header = { typ: "at+jwt", alg: "RS256" };
const encode = value => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64url");
const signature = encode("unit-only-not-a-signature");
const wire = (payload = claims, protectedHeader = header) => `${encode(protectedHeader)}.${encode(payload)}.${signature}`;
const inspect = (accessToken = wire(), extra = {}) => assertIssuedTokenProfile({
  accessToken, responseScope: readerScope, issuer, resource, protocolClientId, ...extra,
});

test("asserts only the decoded issuer profile, never signature or live authority", () => {
  const receipt = inspect();
  assert.deepEqual(receipt, {
    jwt_audience: "configured-resource-string",
    jwt_client_id: "exact-registered-protocol-id",
    jwt_issuer: "exact-configured-issuer",
    jwt_typ: "at+jwt",
    jwt_alg: "RS256",
    jwt_dates: "integer-numericdate",
    jwt_scope: "standard-string-and-response-match",
    jwt_assertion: "decoded-wire-profile-only",
  });
  assert.ok(Object.isFrozen(receipt));
  const reported = JSON.stringify(receipt);
  for (const privateValue of [wire(), issuer, resource, protocolClientId]) {
    assert.equal(reported.includes(privateValue), false);
  }
  assert.equal(Object.hasOwn(receipt, "signature_verified"), false);
  assert.equal(Object.hasOwn(receipt, "policy3_qualified"), false);
});

test("accepts the exact closed scope sets in the issuer's order, with matching response order", () => {
  for (const [profile, scope] of [
    ["reader", readerScope], ["submission-export", submissionExportScope], ["submission-export-cancel", submissionExportCancelScope],
  ]) {
    for (const responseScope of [scope, scope.split(" ").sort().join(" "), scope.split(" ").reverse().join(" ")]) {
      assert.equal(inspect(wire({ ...claims, scope: responseScope }), { profile, responseScope }).jwt_scope,
        "standard-string-and-response-match");
    }
  }
});

test("does not reinterpret export-only credentials as cancellation authority or narrow the cancellation profile", () => {
  for (const [profile, scope] of [
    ["submission-export-cancel", submissionExportScope], ["submission-export", submissionExportCancelScope],
  ]) {
    assert.throws(() => inspect(wire({ ...claims, scope }), { profile, responseScope: scope }), ConsumerFailure);
  }
});

test("rejects legacy or ambiguous audiences without repairing them from response metadata", () => {
  for (const aud of [protocolClientId, [resource], [protocolClientId], [], [resource, issuer], null, 1, undefined]) {
    assert.throws(() => inspect(wire({ ...claims, aud })), ConsumerFailure);
  }
  assert.throws(() => inspect(wire({ ...claims, aud: protocolClientId, resource })), ConsumerFailure);
});

test("keeps issuer and public client identity independent of the audience", () => {
  for (const name of ["iss", "client_id"]) {
    for (const value of ["", [], null, undefined, "another", { value: claims[name] }]) {
      assert.throws(() => inspect(wire({ ...claims, [name]: value })), ConsumerFailure);
    }
  }
  assert.throws(() => inspect(wire({ ...claims, client_id: resource })), ConsumerFailure);
  assert.throws(() => inspect(wire({ ...claims, iss: `${issuer}/` })), ConsumerFailure);
  const publicUrlId = "https://client.example.test/mcp-client.json";
  assert.equal(inspect(wire({ ...claims, client_id: publicUrlId }), {
    protocolClientId: publicUrlId,
  }).jwt_client_id, "exact-registered-protocol-id");
});

test("requires exact at+jwt and RS256 rather than a generic or unsigned JWT header", () => {
  for (const changed of [
    { typ: "JWT" }, { typ: "AT+JWT" }, { typ: undefined }, { typ: null },
    { alg: "none" }, { alg: "HS256" }, { alg: "rs256" }, { alg: undefined }, { alg: ["RS256"] },
  ]) {
    assert.throws(() => inspect(wire(claims, { ...header, ...changed })), ConsumerFailure);
  }
});

test("requires integer NumericDates and coherent lifetime without claiming clock validation", () => {
  for (const name of ["iat", "nbf", "exp"]) {
    for (const value of ["1800000000", -1, 0.5, Number.MAX_SAFE_INTEGER + 1, null, true, undefined]) {
      assert.throws(() => inspect(wire({ ...claims, [name]: value })), ConsumerFailure);
    }
  }
  for (const changed of [
    { exp: claims.iat }, { exp: claims.iat - 1 }, { nbf: claims.exp }, { iat: claims.exp },
  ]) {
    assert.throws(() => inspect(wire({ ...claims, ...changed })), ConsumerFailure);
  }
  assert.equal(inspect(wire({ ...claims, iat: 1, nbf: 0, exp: 2 })).jwt_dates, "integer-numericdate");
});

test("rejects legacy scopes, duplicates, malformed separators, widening and profile replacement", () => {
  for (const scope of [
    undefined, null, [], "", `${readerScope} `, ` ${readerScope}`, readerScope.replace(" ", "  "),
    readerScope.replace(" ", "\t"), readerScope.replace(" ", "\n"), `${readerScope} mcp:use`,
    `${readerScope} operations.read`, "mcp:use context.read", submissionExportScope,
  ]) {
    assert.throws(() => inspect(wire({ ...claims, scope }), { responseScope: scope }), ConsumerFailure);
  }
  assert.throws(() => inspect(wire({ ...claims, scopes: readerScope.split(" ") })), ConsumerFailure);
  assert.throws(() => inspect(wire(), { responseScope: readerScope.split(" ").reverse().join(" ") }), ConsumerFailure);
  assert.throws(() => inspect(wire(), { profile: "submission-export" }), ConsumerFailure);
  assert.throws(() => inspect(wire(), { profile: "arbitrary-profile" }), ConsumerFailure);
});

test("rejects malformed segments, JSON objects and UTF-8 without leaking input", () => {
  const valid = wire();
  const segments = valid.split(".");
  const malformed = [
    "", null, {}, `${valid}.extra`, valid.slice(0, valid.lastIndexOf(".")), `${valid}.`, `${valid}\n`, `${valid}\r\n`,
    `${segments[0]}=.${segments[1]}.${signature}`, `${segments[0]}.${segments[1]}.AB`,
    `AA.${segments[1]}.${signature}`, `${segments[0]}.${encode("{secret-unit-canary")}.${signature}`,
    `${segments[0]}.${Buffer.from([0xff]).toString("base64url")}.${signature}`,
  ];
  for (const value of [null, [], 1, true, "primitive"]) {
    const segment = Buffer.from(JSON.stringify(value)).toString("base64url");
    malformed.push(`${segment}.${segments[1]}.${signature}`, `${segments[0]}.${segment}.${signature}`);
  }
  for (const value of malformed) {
    assert.throws(() => inspect(value), error => {
      assert.ok(error instanceof ConsumerFailure);
      assert.equal(JSON.stringify(privateFailure(error, "oauth-exchange")).includes("secret-unit-canary"), false);
      return true;
    });
  }
});

test("rejects duplicate top-level keys including escaped header and claim names", () => {
  const payload = JSON.stringify(claims);
  for (const duplicate of [
    `"aud":${JSON.stringify(resource)}`, `"\\u0061ud":${JSON.stringify(resource)}`,
    `"client_id":${JSON.stringify(protocolClientId)}`, '"iat":1800000000',
  ]) {
    assert.throws(() => inspect(wire(`${payload.slice(0, -1)},${duplicate}}`)), ConsumerFailure);
  }
  for (const duplicate of ['"alg":"RS256"', '"\\u0061lg":"RS256"', '"typ":"at+jwt"']) {
    assert.throws(() => inspect(wire(claims, `${JSON.stringify(header).slice(0, -1)},${duplicate}}`)), ConsumerFailure);
  }
  const extra = { note: 'a quoted "aud": value, { and [ } ]', nested: { aud: "not-an-authority-claim" } };
  assert.throws(() => inspect(wire({ ...claims, extra })), ConsumerFailure);
});

test("requires the exact two header and nine claim keys without mixed or private issuer extensions", () => {
  for (const key of Object.keys(header)) {
    assert.throws(() => inspect(wire(claims, { ...header, [key]: undefined })), ConsumerFailure);
  }
  for (const key of Object.keys(claims)) {
    assert.throws(() => inspect(wire({ ...claims, [key]: undefined })), ConsumerFailure);
  }
  for (const key of ["kid", "jku", "crit", "extra"]) {
    assert.throws(() => inspect(wire(claims, { ...header, [key]: "unit-value" })), ConsumerFailure);
  }
  for (const key of ["azp", "resource", "client", "scopes", "extra"]) {
    assert.throws(() => inspect(wire({ ...claims, [key]: "unit-value" })), ConsumerFailure);
  }
});

test("checks principal UUID and eighty-lowercase-hex token ID shape without asserting database identity", () => {
  for (const sub of [
    undefined, null, 1, "", "42", "00000000-0000-0000-0000-000000000000",
    "ABCDEFAB-ABCD-4ABC-8ABC-ABCDEFABCDEF", `${claims.sub}\n`, [claims.sub],
  ]) {
    assert.throws(() => inspect(wire({ ...claims, sub })), ConsumerFailure);
  }
  for (const jti of [
    undefined, null, 1, "", "a".repeat(79), "a".repeat(81),
    "A".repeat(80), "g".repeat(80), `${"a".repeat(80)}\n`, claims.sub, [claims.jti],
  ]) {
    assert.throws(() => inspect(wire({ ...claims, jti })), ConsumerFailure);
  }
  assert.equal(inspect(wire({
    ...claims, sub: "abcdefab-abcd-4abc-8abc-abcdefabcdef", jti: "0123456789abcdef".repeat(5),
  })).jwt_assertion, "decoded-wire-profile-only");
});

test("enforces the exact token byte ceiling and client-identity byte bound", () => {
  let bounded;
  let expectedClient = protocolClientId;
  for (let size = 0; size < 4; size++) {
    expectedClient = `https://client.example.test/${"x".repeat(size)}client.json`;
    const prefix = `${encode(header)}.${encode({ ...claims, client_id: expectedClient })}.`;
    const length = 16384 - Buffer.byteLength(prefix);
    if (length % 4 !== 1) {
      bounded = `${prefix}${"A".repeat(length)}`;
      break;
    }
  }
  assert.equal(Buffer.byteLength(bounded), 16384);
  assert.equal(inspect(bounded, { protocolClientId: expectedClient }).jwt_assertion, "decoded-wire-profile-only");
  assert.throws(() => inspect(`${bounded}A`, { protocolClientId: expectedClient }), ConsumerFailure);
  const id = "\u00e9".repeat(1024);
  assert.equal(Buffer.byteLength(id), 2048);
  assert.equal(inspect(wire({ ...claims, client_id: id }), { protocolClientId: id }).jwt_client_id,
    "exact-registered-protocol-id");
  assert.throws(() => inspect(wire(), { protocolClientId: `${id}x` }), ConsumerFailure);
  for (const key of ["issuer", "resource", "protocolClientId"]) {
    assert.throws(() => inspect(wire(), { [key]: "" }), ConsumerFailure);
    assert.throws(() => inspect(wire(), { [key]: null }), ConsumerFailure);
  }
});
