const storage = {
  flow: "abendlog.oauth.flow",
  session: "abendlog.oauth.session",
};
let config;
let refreshPending;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, {cache: "no-store", ...options});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new RequestError(response.status, data.error_description || data.error || "The journal could not complete the request.");
  }
  return data;
}

const localPost = (url, body) => jsonRequest(url, {
  method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
});
const callback = () => location.origin + "/";
const getSession = () => JSON.parse(sessionStorage.getItem(storage.session) || "null");
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

function tokenRequest(values) {
  return jsonRequest(config.authDomain + "/oauth2/token", {
    method: "POST",
    body: new URLSearchParams({client_id: config.clientId, ...values}),
  });
}

function storeTokens(tokens, previous) {
  const session = {
    access: tokens.access_token,
    refresh: tokens.refresh_token || previous?.refresh,
    expires: Date.now() + tokens.expires_in * 1000,
  };
  sessionStorage.setItem(storage.session, JSON.stringify(session));
  return session;
}

async function cloudToken() {
  const current = getSession();
  if (!current) throw new RequestError(401, "Please sign in again.");
  if (current.expires > Date.now() + 30000) return current.access;
  if (!refreshPending) {
    refreshPending = tokenRequest({grant_type: "refresh_token", refresh_token: current.refresh})
      .then(tokens => storeTokens(tokens, current).access)
      .catch(error => {
        if (error.status === 400 || error.status === 401) {
          sessionStorage.removeItem(storage.session);
          throw new RequestError(401, "Your session has ended. Please sign in again.");
        }
        throw error;
      })
      .finally(() => { refreshPending = undefined; });
  }
  return refreshPending;
}

export async function initialize() {
  config = await jsonRequest("/config.json");
  if (config.mode === "local") return {mode: "local", ...await jsonRequest("/auth/session")};
  if (config.mode !== "cloud") throw new Error("The journal configuration could not be loaded.");
  const params = new URLSearchParams(location.search);
  if (params.has("code") || params.has("error")) {
    history.replaceState(null, "", "/");
    const flow = JSON.parse(sessionStorage.getItem(storage.flow) || "null");
    sessionStorage.removeItem(storage.flow);
    if (!flow || params.get("state") !== flow.state || Date.now() - flow.created > 10 * 60000) {
      return {mode: "cloud", notice: "This sign-in link has expired. Start a new sign-in."};
    }
    if (params.has("error")) return {mode: "cloud", notice: "Sign-in was cancelled. You can try again."};
    const tokens = await tokenRequest({grant_type: "authorization_code", code: params.get("code"), redirect_uri: callback(), code_verifier: flow.verifier});
    storeTokens(tokens);
  }
  return {mode: "cloud", username: getSession() ? "seblum" : null};
}

export async function signIn(state, password) {
  if (state.mode === "local") {
    return localPost(state.needsSetup ? "/auth/setup" : "/auth/login", {username: "seblum", password});
  }
  const flow = {state: random(), verifier: random(), created: Date.now()};
  sessionStorage.setItem(storage.flow, JSON.stringify(flow));
  const challenge = encode(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(flow.verifier)));
  const params = new URLSearchParams({
    client_id: config.clientId, response_type: "code", redirect_uri: callback(),
    scope: "openid abendlog-api/entries", state: flow.state, code_challenge_method: "S256", code_challenge: challenge,
  });
  location.assign(config.authDomain + "/oauth2/authorize?" + params);
}

export async function signOut(mode) {
  if (mode === "local") return localPost("/auth/logout", {});
  const session = getSession();
  sessionStorage.removeItem(storage.session);
  if (session?.refresh) {
    await fetch(config.authDomain + "/oauth2/revoke", {
      method: "POST", body: new URLSearchParams({client_id: config.clientId, token: session.refresh}),
    }).catch(() => {});
  }
  location.assign(config.authDomain + "/logout?" + new URLSearchParams({client_id: config.clientId, logout_uri: callback()}));
}

export function forgetCloudSession() {
  sessionStorage.removeItem(storage.session);
}

export async function entriesRequest(path, entry) {
  const headers = {};
  if (config.mode === "cloud") headers.Authorization = "Bearer " + await cloudToken();
  if (entry) headers["Content-Type"] = "application/json";
  return jsonRequest((config.mode === "cloud" ? config.apiUrl : "") + path, {
    headers, method: entry ? "PUT" : "GET", body: entry ? JSON.stringify(entry) : undefined,
  });
}
