import { ProtocolError, SdkHttpError } from "@modelcontextprotocol/client";
import { isDeepStrictEqual } from "node:util";
import { check, createSdk, validateStructured } from "./support.mjs";

const options = { timeout: 10000 };

function noPrivateValues(value, secrets) {
  const json = JSON.stringify(value);
  check(typeof json === "string" && Buffer.byteLength(json) <= 262144, "NETWORK_BOUND");
  check(secrets.every(secret => typeof secret === "string" && secret !== "" && !json.includes(secret)), "PRIVACY");
}

function successfulRead(result, operation, tool, secrets) {
  check(result.isError === false, "READ");
  check(result.structuredContent?.operation === operation && result.structuredContent.state === "read", "READ");
  const validator = validateStructured(tool, result.structuredContent);
  check(validator({ ...result.structuredContent, forbidden_extra_property: true }).valid === false, "SCHEMA");
  check(
    Array.isArray(result.content) && result.content.length === 1
      && result.content[0].type === "text"
      && isDeepStrictEqual(JSON.parse(result.content[0].text), result.structuredContent),
    "SCHEMA",
  );
  noPrivateValues(result, secrets);
  return result.structuredContent.data;
}

export async function qualifyReadProtocol({ backend, actor, foreignActor, safeFieldIds, http, provider, revision }) {
  const offset = http.observations.length;
  const tokens = provider.tokens();
  check(tokens && typeof tokens.access_token === "string", "OAUTH_PROVIDER");
  const { client, transport } = createSdk({
    origin: backend.origin,
    http,
    token: () => tokens.access_token,
    revision,
    partition: `${actor.id}:${revision}`,
  });
  const asynchronousErrors = [];
  const expectedErrors = new Set();
  client.onerror = error => { asynchronousErrors.push(error); };
  const privateValues = [
    actor.email, actor.password, actor.totp.secret, foreignActor.email,
    backend.sentinel, tokens.access_token, tokens.refresh_token,
  ];
  const mcpResponses = rpc => http.observations.slice(offset).filter(row => row.rpc === rpc && row.method === "POST");
  const mcpCount = rpc => mcpResponses(rpc).length;
  try {
    await client.connect(transport, options);
    check(client.getProtocolEra() === (revision === "2026-07-28" ? "modern" : "legacy"), "PROTOCOL");
    check(transport.protocolVersion === revision, "PROTOCOL");
    check(client.getServerCapabilities()?.tools !== undefined, "DISCOVERY");
    if (revision === "2026-07-28") {
      check(client.getDiscoverResult()?.supportedVersions?.includes(revision), "DISCOVERY");
      check(mcpCount("server/discover") >= 1 && mcpCount("initialize") === 0, "PROTOCOL");
    } else {
      check(mcpCount("initialize") === 1 && mcpCount("server/discover") === 0, "PROTOCOL");
    }

    const catalog = await client.listTools(undefined, options);
    check(Array.isArray(catalog.tools) && catalog.tools.length === 4, "DISCOVERY");
    check(catalog.nextCursor === undefined && mcpCount("tools/list") >= 2, "PAGINATION");
    const names = catalog.tools.map(tool => tool.name);
    check(new Set(names).size === names.length, "PAGINATION");
    check(JSON.stringify(names) === JSON.stringify([...names].sort()), "PAGINATION");
    check(catalog.tools.every(tool => tool.annotations?.readOnlyHint === true), "DISCOVERY");
    check(catalog.tools.every(tool => tool.inputSchema.additionalProperties === false), "SCHEMA");
    check(!names.includes("formy_create_form"), "DISCOVERY");
    for (const operation of ["context.current", "forms.list", "forms.read", "forms.fields.inspect"]) {
      check(typeof backend.tools[operation] === "string" && names.includes(backend.tools[operation]), "DISCOVERY");
    }
    noPrivateValues(catalog, privateValues);
    const firstPages = mcpCount("tools/list");
    const repeated = await client.listTools(undefined, options);
    check(mcpCount("tools/list") > firstPages, "PRIVACY");
    check(JSON.stringify(repeated.tools) === JSON.stringify(catalog.tools), "DISCOVERY");

    const contextName = backend.tools["context.current"];
    const contextTool = catalog.tools.find(tool => tool.name === contextName);
    const result = await client.callTool({ name: contextName, arguments: {} }, options);
    const context = successfulRead(result, "context.current", contextTool, privateValues);
    check(context.user_id === actor.id && context.client_id === provider.clientInformation().client_id, "READ");
    check(typeof context.connection_id === "string", "READ");

    const formsName = backend.tools["forms.list"];
    const formsTool = catalog.tools.find(tool => tool.name === formsName);
    const formsResult = await client.callTool({
      name: formsName,
      arguments: { workspace_id: actor.workspace_id, limit: 1, cursor: null },
    }, options);
    const forms = successfulRead(formsResult, "forms.list", formsTool, privateValues);
    check(Array.isArray(forms.items) && forms.items.length === 1 && forms.items[0].form_id === actor.form_id, "READ");
    check(forms.items[0].title === actor.form_title && forms.items[0].revision === actor.revision, "READ");
    check(forms.next_cursor === null, "PAGINATION");

    const target = { workspace_id: actor.workspace_id, form_id: actor.form_id };
    for (const operation of ["forms.read", "forms.fields.inspect"]) {
      const name = backend.tools[operation];
      const tool = catalog.tools.find(item => item.name === name);
      const result = await client.callTool({ name, arguments: target }, options);
      const data = successfulRead(result, operation, tool, privateValues);
      check(data.form_id === actor.form_id && data.workspace_id === actor.workspace_id, "READ");
      check(Array.isArray(data.fields), "READ");
      const ids = data.fields.flatMap(field => [field.field_id, ...field.children.map(child => child.field_id)]);
      check(JSON.stringify(ids.sort()) === JSON.stringify([...safeFieldIds].sort()), "AUTHORIZATION");
      if (operation === "forms.read") {
        check(data.projection === "safe_definition_v1" && data.revision === actor.revision, "READ");
      }
    }
    const formTool = catalog.tools.find(tool => tool.name === backend.tools["forms.read"]);
    for (const argumentsValue of [
      { workspace_id: actor.workspace_id, form_id: actor.denied_form_id },
      { workspace_id: foreignActor.workspace_id, form_id: foreignActor.form_id },
    ]) {
      const denied = await client.callTool({ name: formTool.name, arguments: argumentsValue }, options);
      check(denied.isError === true && denied.structuredContent?.code === "not_found", "AUTHORIZATION");
      check(mcpResponses("tools/call").at(-1)?.status === 200, "PROTOCOL");
      validateStructured(formTool, denied.structuredContent);
      noPrivateValues(denied, privateValues);
    }

    const beforeValidation = mcpCount("tools/call");
    const invalid = await client.callTool({
      name: contextName,
      arguments: { invalid_contract_canary: backend.sentinel },
    }, options);
    check(mcpCount("tools/call") > beforeValidation, "PROTOCOL");
    check(invalid.isError === true && invalid.structuredContent?.kind === "error", "PROTOCOL");
    check(invalid.structuredContent.code === "invalid_input", "PROTOCOL");
    check(mcpResponses("tools/call").at(-1)?.status === 200, "PROTOCOL");
    check(!Object.hasOwn(invalid.structuredContent, "state") && !Object.hasOwn(invalid.structuredContent, "data"), "PROTOCOL");
    validateStructured(contextTool, invalid.structuredContent);
    noPrivateValues(invalid, privateValues);

    const beforeUnknown = mcpCount("tools/call");
    let rejected = false;
    let protocolErrorChannel;
    try {
      await client.callTool({ name: "formy_unknown_qualification_operation", arguments: {} }, options);
    } catch (error) {
      rejected = error instanceof ProtocolError && error.code === -32602;
      if (rejected) protocolErrorChannel = "json_rpc_invalid_params";
      if (error instanceof SdkHttpError && error.status === 400) {
        rejected = true;
        protocolErrorChannel = "http_400";
      }
      if (!rejected) throw error;
      expectedErrors.add(error);
    }
    check(rejected && mcpCount("tools/call") > beforeUnknown, "PROTOCOL");
    check(mcpResponses("tools/call").at(-1)?.status === 400, "PROTOCOL");
    check(transport.sessionId === undefined, "PROTOCOL");
    const beforeTerminate = http.requestCount();
    await transport.terminateSession();
    check(http.requestCount() === beforeTerminate, "PROTOCOL");

    const observed = http.observations.slice(offset);
    check(observed.length > 0 && observed.every(row => row.no_store && !row.session), "PRIVACY");
    if (revision === "2026-07-28") {
      const posts = observed.filter(row => row.method === "POST");
      check(posts.every(row => row.envelope_matches_header && row.method_matches_header), "PROTOCOL");
      check(posts.filter(row => row.rpc === "tools/call").every(row => row.tool_name_matches_header), "PROTOCOL");
    }
    check(asynchronousErrors.every(error => expectedErrors.has(error)), "PROTOCOL");
    return {
      revision,
      era: client.getProtocolEra(),
      tool_count: names.length,
      catalog_http_pages: firstPages,
      read_calls: 4,
      concealed_denials: 2,
      tool_error_observed: true,
      protocol_error_observed: true,
      protocol_error_channel: protocolErrorChannel,
      response_modes: [...new Set(observed.filter(row => row.method === "POST").map(row => row.mode))],
      session_issued: false,
      connectionId: context.connection_id,
    };
  } finally {
    await client.close();
  }
}
