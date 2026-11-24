import { randomBytes } from "node:crypto";
import { check } from "./support.mjs";

export class MemoryOAuthProvider {
  #client;
  #tokens;
  #verifier;
  #discovery;
  #authorization;
  #state = randomBytes(32).toString("hex");

  constructor(origin, redirectUrl) {
    this.origin = origin;
    this.redirectUrl = redirectUrl;
    const callback = new URL(redirectUrl);
    check(
      callback.protocol === "http:" && callback.hostname === "127.0.0.1"
        && callback.port !== "" && callback.pathname === "/callback"
        && !callback.search && !callback.hash && !callback.username && !callback.password,
      "OAUTH_PROVIDER",
    );
  }

  get clientMetadata() {
    return {
      client_name: "Formy independent SDK qualification",
      redirect_uris: [this.redirectUrl],
      token_endpoint_auth_method: "none",
      application_type: "native",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    };
  }

  state() {
    return this.#state;
  }

  #issuer(context) {
    check(context?.issuer === undefined || context.issuer === this.origin, "OAUTH_ISSUER");
  }

  clientInformation(context) {
    this.#issuer(context);
    return structuredClone(this.#client);
  }

  saveClientInformation(value, context) {
    this.#issuer(context);
    check(value?.issuer === this.origin && typeof value.client_id === "string", "OAUTH_ISSUER");
    check(!Object.hasOwn(value, "client_secret"), "OAUTH_PROVIDER");
    this.#client = structuredClone(value);
  }

  tokens(context) {
    this.#issuer(context);
    return structuredClone(this.#tokens);
  }

  saveTokens(value, context) {
    this.#issuer(context);
    check(
      value?.issuer === this.origin && typeof value.access_token === "string"
        && value.access_token.length <= 16384 && typeof value.refresh_token === "string"
        && value.refresh_token.length <= 16384,
      "OAUTH_PROVIDER",
    );
    this.#tokens = structuredClone(value);
  }

  redirectToAuthorization(value) {
    check(
      value instanceof URL && value.origin === this.origin
        && value.pathname === "/mcp/oauth/authorize" && !value.username && !value.password,
      "OAUTH_PROVIDER",
    );
    check(value.searchParams.get("state") === this.#state, "OAUTH_STATE");
    check(value.searchParams.get("code_challenge_method") === "S256", "OAUTH_PROVIDER");
    this.#authorization = new URL(value);
  }

  authorizationUrl() {
    check(this.#authorization instanceof URL, "OAUTH_PROVIDER");
    return new URL(this.#authorization);
  }

  saveCodeVerifier(value) {
    check(typeof value === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(value), "OAUTH_PROVIDER");
    this.#verifier = value;
  }

  codeVerifier() {
    check(typeof this.#verifier === "string", "OAUTH_PROVIDER");
    return this.#verifier;
  }

  saveDiscoveryState(value) {
    check(
      value?.authorizationServerMetadata?.issuer === this.origin
        && value.authorizationServerUrl === this.origin
        && value.resourceMetadata?.resource === `${this.origin}/mcp`,
      "OAUTH_ISSUER",
    );
    this.#discovery = structuredClone(value);
  }

  discoveryState() {
    return structuredClone(this.#discovery);
  }

  invalidateCredentials(scope) {
    check(["all", "client", "tokens", "verifier", "discovery"].includes(scope), "OAUTH_PROVIDER");
    if (scope === "all" || scope === "client") this.#client = undefined;
    if (scope === "all" || scope === "tokens") this.#tokens = undefined;
    if (scope === "all" || scope === "verifier") this.#verifier = undefined;
    if (scope === "all" || scope === "discovery") this.#discovery = undefined;
  }
}
