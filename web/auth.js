const storage = "abendlog.session";
// The Android app stays signed in between launches. Browsers forget the session with the tab.
const store = () => navigator.userAgent.includes("AbendLogApp") ? localStorage : sessionStorage;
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
  if (!response.ok) throw new RequestError(response.status, data.error || "The journal could not complete the request.");
  return data;
}

const localPost = (url, body) => jsonRequest(url, {
  method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
});
const getSession = () => JSON.parse(store().getItem(storage) || "null");

async function cognito(action, input) {
  const response = await fetch(`https://cognito-idp.${config.region}.amazonaws.com/`, {
    method: "POST",
    headers: {"Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "AWSCognitoIdentityProviderService." + action},
    body: JSON.stringify({ClientId: config.clientId, ...input}),
  });
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const code = String(data.__type || "").split("#").pop();
  const rejected = code === "NotAuthorizedException" || code === "UserNotFoundException";
  throw new RequestError(rejected ? 401 : response.status,
    rejected ? "The username or password is incorrect, or this session has expired." : data.message || "Sign-in is temporarily unavailable. Please try again.");
}

function storeTokens(tokens, username, refresh) {
  const session = {
    access: tokens.AccessToken,
    refresh: tokens.RefreshToken || refresh,
    expires: Date.now() + tokens.ExpiresIn * 1000,
    username,
  };
  store().setItem(storage, JSON.stringify(session));
  return session;
}

// Invited accounts choose their own password the first time they sign in.
function finishSignIn(result, username) {
  if (result.AuthenticationResult) return {username: storeTokens(result.AuthenticationResult, username).username};
  if (result.ChallengeName === "NEW_PASSWORD_REQUIRED") {
    return {challenge: {session: result.Session, username, id: result.ChallengeParameters?.USER_ID_FOR_SRP || username}};
  }
  throw new Error("This account needs a sign-in method that is not available here.");
}

async function cloudToken() {
  const current = getSession();
  if (!current) throw new RequestError(401, "Please sign in again.");
  if (current.expires > Date.now() + 30000) return current.access;
  if (!refreshPending) {
    refreshPending = cognito("InitiateAuth", {AuthFlow: "REFRESH_TOKEN_AUTH", AuthParameters: {REFRESH_TOKEN: current.refresh}})
      .then(result => storeTokens(result.AuthenticationResult, current.username, current.refresh).access)
      .catch(error => {
        if (error.status === 401) {
          forgetCloudSession();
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
  return {mode: "cloud", username: getSession()?.username || null};
}

export async function signIn(state, username, password) {
  if (state.mode === "local") {
    return localPost(state.needsSetup ? "/auth/setup" : "/auth/login", {username, password});
  }
  return finishSignIn(await cognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: {USERNAME: username, PASSWORD: password},
  }), username);
}

export async function choosePassword(challenge, password) {
  return finishSignIn(await cognito("RespondToAuthChallenge", {
    ChallengeName: "NEW_PASSWORD_REQUIRED", Session: challenge.session,
    ChallengeResponses: {USERNAME: challenge.id, NEW_PASSWORD: password},
  }), challenge.username);
}

export const sendResetCode = username => cognito("ForgotPassword", {Username: username});
export const resetPassword = (username, code, password) =>
  cognito("ConfirmForgotPassword", {Username: username, ConfirmationCode: code, Password: password});

export async function signOut(mode) {
  if (mode === "local") return localPost("/auth/logout", {});
  const session = getSession();
  forgetCloudSession();
  if (session?.refresh) await cognito("RevokeToken", {Token: session.refresh}).catch(() => {});
}

export function forgetCloudSession() {
  store().removeItem(storage);
}

export async function entriesRequest(path, entry) {
  const headers = {};
  if (config.mode === "cloud") headers.Authorization = "Bearer " + await cloudToken();
  if (entry) headers["Content-Type"] = "application/json";
  return jsonRequest((config.mode === "cloud" ? config.apiUrl : "") + path, {
    headers, method: entry ? "PUT" : "GET", body: entry ? JSON.stringify(entry) : undefined,
  });
}
