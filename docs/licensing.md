# Licensing

Takewon's own code is source-available, not open source. Anyone can read it, change it and run it for their own business or for personal use under the Sustainable Use License, version 1.0 ([LICENSE](../LICENSE)). Code in files with `.paid.` in the file name, or `.paid` in a folder name, is under the Takewon License ([LICENSE_PAID.md](../LICENSE_PAID.md)) and needs a paid licence key or a hosted plan to use in production. The pattern is the one n8n uses with its `.ee.` files.

The NCA Toolkit, the engine Takewon drives, is a separate program under its own licence (GPL-2.0) and stays free and open source.

Releases published before this change were licensed under the AGPL-3.0-or-later. Those copies stay available under the AGPL; the new terms apply from the first release after the change.

Outside contributions need the [contributor licence agreement](../CONTRIBUTOR_LICENSE_AGREEMENT.md).

## Review of toolkit material inside this repository

GPL-2.0 code can't be relicensed under source-available terms by anyone but its copyright holder, so before the switch every file taken from the toolkit was found and given an outcome. Checked 2026-11-29 (Beads dash-f8lx.1).

How it was checked: read NOTICE, the old LICENSE and the git history (every commit in this repository is by its owner), searched the code for toolkit routes, Postman material and copied Python, and listed the licence of every dependency (`pnpm licenses list`).

| File                                              | Taken from                                                                                             | Used by                                                 | Outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/step-catalog/test/toolkit-schemas.json` | The request schemas in the toolkit's `@validate_payload(...)` route decorators (GPL-2.0)               | `packages/step-catalog/test/toolkit-match.test.ts` only | Kept under GPL-2.0 and marked in NOTICE. It is test data, not part of any build, and nothing outside the tests reads it (`scripts/licence.test.mjs` checks this).                                                                                                                                                                                                                                                                                                   |
| `packages/step-catalog/src/recipes.ts`            | The FFmpeg compose examples in the toolkit's Postman collection, with sample values turned into blanks | The step catalog, shipped in the app and the agent      | **Open.** The Postman collection is not in the toolkit's git repository and carries no stated licence, and the copied parts are short FFmpeg filter graphs. Two clean ways to close it: written permission from the toolkit's author to use the examples under Takewon's terms, or rewriting each filter graph from FFmpeg's own documentation. Until then the file is core code: it never holds or imports paid features (`scripts/licence.test.mjs` checks this). |

Takewon calls the toolkit only over its web API, so the toolkit's GPL-2.0 does not reach the rest of Takewon.

## Dependencies

All dependencies are MIT, Apache-2.0, BSD, ISC or similar, with these to note:

- `@img/sharp-libvips-*` (LGPL-3.0-or-later): loaded as a separate library by `sharp`, which LGPL allows in any program.
- `axe-core`, `lightningcss` (MPL-2.0): unchanged, used as published.
- `jszip` (MIT or GPL-3.0-or-later): used under MIT.
- `dompurify` (MPL-2.0 or Apache-2.0): used under Apache-2.0.
- `@better-auth-ui/*` show no licence field in their package metadata; Better Auth UI is MIT (see `src/components/auth/LICENSE-better-auth-ui`). `css-value` and `khroma` also show none in their metadata; their own licence files say MIT.

A lawyer reads LICENSE, LICENSE_PAID.md, the contributor agreement and this page before the first paid key is sold.
