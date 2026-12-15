import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import test from "node:test";
import {entriesRequest, initialize, signIn, signOut} from "../web/auth.js";

test("Cognito uses PKCE, rejects mismatched state, refreshes access tokens, and signs out", async t => {
  const saved = new Map(), requests = [];
  const location = {origin: "https://journal.example.test", search: "", assign: url => { location.next = new URL(url); }};
  const config = {mode: "cloud", clientId: "test-client", apiUrl: "https://api.example.test", authDomain: "https://login.example.test"};
  const globals = {
    location,
    history: {replaceState() { location.search = ""; }},
    sessionStorage: {getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key)},
    fetch: async (url, options = {}) => {
      requests.push({url, options});
      if (url === "/config.json") return Response.json(config);
      if (url.endsWith("/token")) {
        return options.body.get("grant_type") === "authorization_code"
          ? Response.json({access_token: "expired-access", refresh_token: "test-refresh", expires_in: 0})
          : Response.json({access_token: "fresh-access", expires_in: 3600});
      }
      if (url.endsWith("/revoke")) return Response.json({});
      if (url.startsWith(config.apiUrl)) return Response.json({entries: []});
      throw new Error("Unexpected request");
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  const state = await initialize();
  await signIn(state);
  location.search = "?code=wrong&state=wrong";
  assert.match((await initialize()).notice, /start a new sign-in/i);
  assert.equal(requests.filter(r => r.url.endsWith("/token")).length, 0);

  await signIn(state);
  const params = location.next.searchParams;
  assert.equal(location.next.origin, config.authDomain);
  assert.equal(params.get("code_challenge_method"), "S256");
  assert.equal(params.get("redirect_uri"), location.origin + "/");
  location.search = "?code=valid&state=" + params.get("state");
  assert.equal((await initialize()).username, "seblum");
  const exchange = requests.find(r => r.url.endsWith("/token"));
  const verifier = exchange.options.body.get("code_verifier");
  const hash = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
  assert.equal(params.get("code_challenge"), hash);
  await Promise.all([entriesRequest("/entries?from=2026-01-01&to=2026-01-31"), entriesRequest("/entries?from=2026-01-02&to=2026-01-09")]);
  assert.equal(requests.filter(r => r.options.body?.get?.("grant_type") === "refresh_token").length, 1);
  assert.ok(requests.filter(r => r.url.startsWith(config.apiUrl)).every(r => r.options.headers.Authorization === "Bearer fresh-access"));
  await signOut("cloud");
  assert.equal(location.next.pathname, "/logout");
  assert.equal(saved.size, 0);
  assert.equal(requests.find(r => r.url.endsWith("/revoke")).options.body.get("token"), "test-refresh");
});
