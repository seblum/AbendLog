import assert from "node:assert/strict";
import test from "node:test";
import {choosePassword, entriesRequest, initialize, resetPassword, sendResetCode, signIn, signOut} from "../web/auth.js";

const config = {mode: "cloud", clientId: "test-client", region: "eu-central-1", apiUrl: "https://api.example.test"};
const tokens = (access, seconds, refresh) => ({AuthenticationResult: {AccessToken: access, ExpiresIn: seconds, RefreshToken: refresh}});

async function setup(t, answers, app = false) {
  const saved = new Map(), calls = [], api = [];
  const unused = {getItem: () => null, setItem: () => assert.fail("Wrong storage"), removeItem: () => {}};
  const storage = {getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: key => saved.delete(key)};
  const globals = {
    navigator: {userAgent: app ? "Mozilla/5.0 AbendLogApp" : "Mozilla/5.0"},
    sessionStorage: app ? unused : storage,
    localStorage: app ? storage : unused,
    fetch: async (url, options = {}) => {
      if (url === "/config.json") return Response.json(config);
      if (url === "https://cognito-idp.eu-central-1.amazonaws.com/") {
        const action = options.headers["X-Amz-Target"].split(".").pop();
        const input = JSON.parse(options.body);
        calls.push({action, input});
        const answer = answers[input.AuthFlow || action] ?? {};
        return answer.__type ? Response.json(answer, {status: 400}) : Response.json(answer);
      }
      assert.ok(url.startsWith(config.apiUrl), "Unexpected request to " + url);
      api.push(options.headers.Authorization);
      return Response.json({entries: []});
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  }
  return {saved, calls, api, state: await initialize()};
}

test("signs in, refreshes once for parallel requests, and revokes the session on sign-out", async t => {
  const h = await setup(t, {USER_PASSWORD_AUTH: tokens("short-lived", 0, "test-refresh"), REFRESH_TOKEN_AUTH: tokens("fresh", 3600)});
  assert.equal(h.state.username, null);
  assert.deepEqual(await signIn(h.state, "seblum", "InputPassword123"), {username: "seblum"});
  assert.deepEqual(h.calls[0].input, {ClientId: "test-client", AuthFlow: "USER_PASSWORD_AUTH", AuthParameters: {USERNAME: "seblum", PASSWORD: "InputPassword123"}});
  assert.ok(![...h.saved.values()].join().includes("InputPassword123"));
  assert.equal((await initialize()).username, "seblum");
  await Promise.all([entriesRequest("/entries?a"), entriesRequest("/entries?b")]);
  await entriesRequest("/entries?c");
  assert.equal(h.calls.filter(c => c.input.AuthFlow === "REFRESH_TOKEN_AUTH").length, 1);
  assert.deepEqual(h.api, ["Bearer fresh", "Bearer fresh", "Bearer fresh"]);
  await signOut("cloud");
  assert.equal(h.saved.size, 0);
  assert.deepEqual(h.calls.at(-1), {action: "RevokeToken", input: {ClientId: "test-client", Token: "test-refresh"}});
});

test("an invited account chooses its own password before it is signed in", async t => {
  const h = await setup(t, {
    USER_PASSWORD_AUTH: {ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "test-session", ChallengeParameters: {USER_ID_FOR_SRP: "account-id"}},
    RespondToAuthChallenge: tokens("access", 3600, "test-refresh"),
  });
  const {challenge} = await signIn(h.state, "seblum", "Temporary123");
  assert.equal(h.saved.size, 0);
  assert.deepEqual(await choosePassword(challenge, "OwnPassword1234"), {username: "seblum"});
  assert.deepEqual(h.calls.at(-1).input, {ClientId: "test-client", ChallengeName: "NEW_PASSWORD_REQUIRED", Session: "test-session",
    ChallengeResponses: {USERNAME: "account-id", NEW_PASSWORD: "OwnPassword1234"}});
});

test("resets a forgotten password with the emailed code", async t => {
  const h = await setup(t, {});
  await sendResetCode("seblum");
  await resetPassword("seblum", "123456", "OwnPassword1234");
  assert.deepEqual(h.calls, [
    {action: "ForgotPassword", input: {ClientId: "test-client", Username: "seblum"}},
    {action: "ConfirmForgotPassword", input: {ClientId: "test-client", Username: "seblum", ConfirmationCode: "123456", Password: "OwnPassword1234"}},
  ]);
});

test("rejected passwords and ended sessions do not leave a sign-in behind", async t => {
  const rejected = {__type: "NotAuthorizedException", message: "Incorrect username or password."};
  const answers = {USER_PASSWORD_AUTH: rejected, REFRESH_TOKEN_AUTH: rejected};
  const h = await setup(t, answers);
  await assert.rejects(signIn(h.state, "seblum", "wrong"), {status: 401, message: /incorrect/});
  assert.equal(h.saved.size, 0);
  answers.USER_PASSWORD_AUTH = tokens("short-lived", 0, "test-refresh");
  await signIn(h.state, "seblum", "InputPassword123");
  await assert.rejects(entriesRequest("/entries"), {status: 401, message: /session has ended/});
  assert.equal(h.saved.size, 0);
});

test("the Android app keeps the session between launches", async t => {
  const h = await setup(t, {USER_PASSWORD_AUTH: tokens("access", 3600, "test-refresh")}, true);
  await signIn(h.state, "seblum", "InputPassword123");
  assert.equal((await initialize()).username, "seblum");
  await signOut("cloud");
  assert.equal((await initialize()).username, null);
});
