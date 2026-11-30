# Site recordings

The screen recordings on takewon.com are made here, so they can be made again whenever the
app changes. Each scene signs in to a deployed build of the app (a branch preview, which is a
production build on the preview backend), opens the demo team, does one thing the way a
person would, and is saved as a 1600x1000 MP4 that opens on the whole app window.

```bash
APP_URL=https://<preview>.vercel.app/?_vercel_share=<token> \
DEMO_EMAIL=... DEMO_PASSWORD=... \
node scripts/videos/site/record.mjs thumbnails carousels
```

The files land in `scripts/videos/site/out/` (not committed); copy them to
`ncat-site/public/media/features/`.
