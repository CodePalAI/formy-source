import { ProtocolError, SdkHttpError, UnauthorizedError } from "@modelcontextprotocol/client";
import { browserHeaders, refreshCredentials } from "./oauth-flow.mjs";
import { check, createSdk, validateStructured } from "./support.mjs";

const options = { timeout: 10000 };

export async function qualifyIsolation({ backend, http, primary, secondary, privateValues, phase }) {
  const clients = [];
  const errors = [];
  const expectedErrors = new Set();
  const sdk = (token, partition) => {
    const connection = createSdk({ origin: backend.origin, http, token: () => token, revision: "2026-07-28", partition });
    connection.client.onerror = error => { errors.push(error); };
    clients.push(connection.client);
    return connection;
  };
  const expectUnauthorized = async operation => {
    const before = http.observations.length;
    const beforeErrors = errors.length;
    let rejected = false;
    try {
      await operation();
    } catch (error) {
      rejected = error instanceof UnauthorizedError || error instanceof SdkHttpError && error.status === 401;
      if (!rejected) throw error;
      expectedErrors.add(error);
    }
    const row = http.observations.slice(before).filter(value => value.method === "POST").at(-1);
    check(rejected && row?.status === 401 && row.no_store && row.resource_challenge, "AUTHORIZATION");
    for (const error of errors.slice(beforeErrors)) {
      check(error instanceof UnauthorizedError || error instanceof SdkHttpError && error.status === 401, "AUTHORIZATION");
      expectedErrors.add(error);
    }
  };
  const readContext = async (client, expected) => {
    const catalog = await client.listTools(undefined, options);
    const tool = catalog.tools.find(value => value.name === backend.tools["context.current"]);
    check(tool, "DISCOVERY");
    const result = await client.callTool({ name: tool.name, arguments: {} }, options);
    check(result.isError === false, "READ");
    validateStructured(tool, result.structuredContent);
    check(
      result.structuredContent.data.user_id === expected.actor.id
        && result.structuredContent.data.connection_id === expected.connectionId,
      "AUTHORIZATION",
    );
  };
  try {
    phase("identity");
    check(primary.actor.id !== secondary.actor.id && primary.connectionId !== secondary.connectionId, "BACKEND_CONTRACT");
    const first = sdk(primary.provider.tokens().access_token, "primary");
    const second = sdk(secondary.provider.tokens().access_token, "secondary");
    await first.client.connect(first.transport, options);
    await second.client.connect(second.transport, options);
    await readContext(first.client, primary);
    await readContext(second.client, secondary);

    phase("cursor");
    const page = await first.client.request({ method: "tools/list", params: {} }, options);
    check(page.tools.length === 2 && typeof page.nextCursor === "string" && page.nextCursor.length <= 4096, "PAGINATION");
    const next = await first.client.listTools({ cursor: page.nextCursor }, options);
    check(next.tools.length === 2 && next.nextCursor === undefined, "PAGINATION");
    check(new Set([...page.tools, ...next.tools].map(value => value.name)).size === 4, "PAGINATION");
    const beforeForeign = http.observations.length;
    let foreignRejected = false;
    let cursorErrorChannel;
    try {
      await second.client.listTools({ cursor: page.nextCursor }, options);
    } catch (error) {
      foreignRejected = error instanceof ProtocolError && error.code === -32602;
      if (foreignRejected) cursorErrorChannel = "json_rpc_invalid_params";
      if (error instanceof SdkHttpError && error.status === 400) {
        foreignRejected = true;
        cursorErrorChannel = "http_400";
      }
      if (!foreignRejected) throw error;
      expectedErrors.add(error);
    }
    check(
      foreignRejected && http.observations.slice(beforeForeign).some(
        value => value.rpc === "tools/list" && value.status === 400 && value.no_store,
      ),
      "PAGINATION",
    );

    phase("browser-auth");
    const browser = sdk(primary.browserToken, "browser-is-not-mcp");
    await expectUnauthorized(() => browser.client.connect(browser.transport, options));

    phase("refresh");
    const previous = await refreshCredentials({ backend, http, provider: primary.provider, privateValues });
    check(previous.access_token !== primary.provider.tokens().access_token, "AUTHORIZATION");
    phase("old-access");
    await expectUnauthorized(() => first.client.callTool({
      name: backend.tools["context.current"], arguments: {},
    }, options));
    phase("rotated-read");
    const rotated = sdk(primary.provider.tokens().access_token, "primary-rotated");
    await rotated.client.connect(rotated.transport, options);
    await readContext(rotated.client, primary);

    phase("revocation");
    const revokeUrl = new URL(`/mcp/connections/${secondary.connectionId}`, backend.origin);
    const missingJsonHeaders = browserHeaders(backend.origin, secondary.browserToken);
    delete missingJsonHeaders["Content-Type"];
    const rejectedRevoke = await http.fetch(revokeUrl, {
      method: "DELETE",
      headers: missingJsonHeaders,
    });
    check(
      rejectedRevoke.status === 403 && rejectedRevoke.headers.get("cache-control")?.includes("no-store")
        && (await rejectedRevoke.json()).error === "access_denied",
      "AUTHORIZATION",
    );
    await readContext(second.client, secondary);
    const revoked = await http.fetch(revokeUrl, {
      method: "DELETE",
      headers: browserHeaders(backend.origin, secondary.browserToken),
    });
    await revoked.body?.cancel();
    check(revoked.status === 204 && revoked.headers.get("cache-control")?.includes("no-store"), "AUTHORIZATION");
    await expectUnauthorized(() => second.client.listTools(undefined, options));
    phase("surviving-read");
    await readContext(rotated.client, primary);
    check(errors.every(error => expectedErrors.has(error)), "PROTOCOL");
    return {
      identity_isolation: true,
      explicit_sdk_pagination: true,
      foreign_catalog_cursor_rejected: true,
      cursor_error_channel: cursorErrorChannel,
      browser_jwt_rejected: true,
      sdk_refresh_rotation: true,
      old_access_token_rejected: true,
      missing_json_revoke_rejected: true,
      rejected_revoke_preserves_connection: true,
      real_connection_revocation: true,
      stale_catalog_not_served: true,
      independent_connection_survives: true,
      authentication_challenges: 3,
    };
  } finally {
    await Promise.all(clients.map(client => client.close()));
  }
}
