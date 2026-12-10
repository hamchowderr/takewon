# Site recordings

The screen recordings on takewon.com are made here, so they can be made again whenever the
app changes. Each scene signs in to a deployed build of the app (a branch preview, which is a
production build on the preview backend), opens the demo team, does one thing the way a
person would, and is saved as a 1600x1000 MP4 that opens on the whole app window.

## The demo team

Northlight Media (`demo.mjs`): a coral and orange logo (`demo/northlight-logo.png`), its brand
colour, and NASA's public domain "Meet Zena Cardman" profile as its footage.

1. Make a demo person on the preview backend, never on the live app. Preview sign-up is
   invite-only and sends no email, so create the person and their password sign-in directly
   (hash the password with `hashPassword` from `better-auth/crypto`):

   ```bash
   CONVEX_SELF_HOSTED_URL=https://preview-api.takewon.com CONVEX_SELF_HOSTED_ADMIN_KEY=... \
   npx convex run --component betterAuth adapter:create \
     '{"input":{"model":"user","data":{"email":"<demo email>","name":"Maya Ortiz","emailVerified":true,"createdAt":<now>,"updatedAt":<now>}}}'
   # then model "account": {"userId":"<id>","providerId":"credential","accountId":"<id>","password":"<hash>",...}
   ```

2. A person with no team lands on onboarding; setup names the team and skips the rest.

3. Get the team ready. This makes the team, closes the guided tours, sets the logo and colour,
   uploads the footage, adds the ready-made automations the kits need and runs them on the
   footage. It is safe to run again: it only adds what is missing.

   ```bash
   APP_URL=... DEMO_EMAIL=... DEMO_PASSWORD=... node scripts/videos/site/setup.mjs
   ```

## Recording

```bash
APP_URL=https://<preview>.vercel.app/?_vercel_share=<token> \
DEMO_EMAIL=... DEMO_PASSWORD=... \
node scripts/videos/site/record.mjs effects thumbnails
```

With no scene names it records every scene in `scenes.mjs`. The files land in
`scripts/videos/site/out/` (not committed); copy the `.mp4` files to
`ncat-site/public/media/features/`, whose tests check the size, the whole window and the logo.

The sign-in is kept in `out/session.json` and reused, because the app limits how often one
person may sign in. The browser runs without its cross-origin check, because the file store
only lets the live app's own address read and write files.
