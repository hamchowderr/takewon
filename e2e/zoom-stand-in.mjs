// A stand-in for Zoom, for the browser tests and local runs: its sign-in page (which
// signs in at once and sends the person back), its token and user requests, and one
// account's cloud recordings. Nothing here is used by the product.
import { read, readJson, routeServer, signInAtOnce } from "./stand-in-http.mjs";

import { meeting, ZOOM, ZOOM_PORT, ZOOM_USER } from "./zoom-data.mjs";

// Who is signed in to Zoom. A browser test names its own account (POST /stand-in/user),
// since one Zoom account can be connected to only one team.
let user = ZOOM_USER;

const colleague = () => `${user.id}-colleague`;
const ownRecordings = () => [200, { meetings: [meeting(undefined, undefined, user.id)] }];

const server = routeServer(ZOOM, {
  exact: {
    "* /oauth/authorize": ({ url, response }) => {
      signInAtOnce(url, response);
    },
    async "POST /oauth/token"({ request }) {
      await read(request);
      return [
        200,
        { access_token: "stand-in-access", refresh_token: "stand-in-refresh", expires_in: 3600 },
      ];
    },
    "* /oauth/revoke": () => [200, {}],
    async "POST /stand-in/user"({ request }) {
      user = { ...ZOOM_USER, ...(await readJson(request)) };
      return [200, user];
    },
    "* /v2/users/me": () => [200, user],
    // The whole account, host by host: a colleague as well as the signed-in admin.
    "* /v2/users": () => [200, { users: [{ id: user.id }, { id: colleague() }] }],
    "* /v2/users/me/recordings": ownRecordings,
    "* /health": () => [200, { ok: true }],
  },
  // These name the signed-in user, who a test can change.
  families: [
    // Like real Zoom: the one-call account list is only for master accounts.
    [
      (path) => path.startsWith("/v2/accounts/"),
      () => [400, { code: 200, message: "Only available for master account." }],
    ],
    [
      (path) => path === `/v2/users/${colleague()}/recordings`,
      () => [
        200,
        { meetings: [meeting(`team-meeting-${user.id}==`, "Team Standup", colleague())] },
      ],
    ],
    [(path) => path === `/v2/users/${user.id}/recordings`, ownRecordings],
  ],
  missing: [404, { message: "unknown" }],
});

server.listen(ZOOM_PORT, "127.0.0.1");
