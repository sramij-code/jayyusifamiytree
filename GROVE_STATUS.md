# Grove project summary

Updated December 31, 2026

**The database is live. The public Grove site is still a temporary demo.** Google sign-in is disabled, and edits made in the interactive chart disappear on reload. Use fictional data until the signed-in chart can save and reopen a tree.

Grove is the working name for a service where people can build private family trees, invite relatives and use the familiar Jayyusi chart. The initial plan is free membership without billing. No paid infrastructure was added.

## What runs where

| Location | Current behavior |
| --- | --- |
| [Original Jayyusi site](https://sramij-code.github.io/jayyusifamiytree/) | The existing public tree, proposals and edit log remain in place. The family records have not been migrated into Grove. |
| [Public Grove preview](https://sramij-code.github.io/jayyusifamiytree/preview/) | GitHub Pages serves the older list-based sample from `preview/`. No login or permanent storage. |
| [Grove source](grove/) | The local build includes the interactive chart, a separate list editor, Google sign-in code and sharing controls. Building locally does not update `preview/`. |
| [Supabase dashboard](https://supabase.com/dashboard/project/swwukbafkibgazlzshkr) | Grove uses the existing `jioussyfamilytree` project. RouteMate was left untouched. |

## What we built

- **Interactive preview.** Both starting a tree and exploring a sample use the original chart engine. It supports Arabic and English search, zoom, pan, branch expansion, adding relatives, renaming, deletion and undo.
- **Account workflow.** The app has Google sign-in through Supabase with PKCE, session restoration and sign-out. The signed-in list editor calls the database API. Owners can create trees and invite read-only viewers by Google email. Owners share the site link manually. Invitations expire after seven days, and owners can revoke access.
- **Pilot limits.** The database allows three owned trees per account, 1,000 people per tree and 25 invitation records per tree. These are Grove product choices. Expired invitations count until revoked.
- **Deployment.** The default build creates a temporary demo. The production build uses the approved shared project and its public browser key. No Google client secret belongs in the repository.

## Database decision and safeguards

Both free Supabase project slots were occupied. We chose to share the existing family project to avoid an upgrade or interrupting RouteMate. The two apps share service quotas, availability and authentication settings.

The [initial migration](grove/schema.sql) was applied successfully. **Do not rerun it on the existing project.** Use incremental migrations for future changes. The private `grove` schema holds `trees`, `people`, `parents` and `access`. Row-level security is enabled. Browser requests go through `public.grove_api`, which checks the signed-in user, a confirmed email and a matching verified Google identity. It enforces owner and viewer permissions, revision checks and ancestry rules.

The original site's anonymous read and insert policies on `proposals` and `ops_log` remain unchanged. Review what those tables expose before launch. Keep Grove records out of those tables and out of the public family data files.

## Verification

- **Live checks on December 31.** Both public pages returned HTTP 200. The deployed preview script matched the older `preview/app.js`. An anonymous Grove list request returned HTTP 401. Requests for zero rows from both legacy endpoints returned HTTP 200. Supabase Auth reported Google disabled.
- **Last local test run.** All 1,070 original tests passed. Grove's database tests, simulated Google login and logout, mobile and desktop browser tests, and both builds passed.
- **Still unverified.** Real Google login, hosted access between two accounts, concurrent editing and recovery from backup. The dashboard previously showed an unhealthy status. The endpoint checks alone do not establish full service health.

## Next steps before inviting families

1. **Check Supabase health and configure Google.** Create a Google OAuth web client with `https://swwukbafkibgazlzshkr.supabase.co/auth/v1/callback` as its redirect URI. Enable Google in Supabase. Add Grove's exact HTTPS return address to the redirect allowlist while preserving existing clients.
2. **Connect the chart to saved trees.** The chart models partnerships and generations. The current database stores parent-child links only. Decide how to preserve partners, including couples without children, before wiring chart edits to the API. Verify that edits survive reload and viewers cannot edit.
3. **Run a private pilot on a separate hostname.** Cloudflare Pages is the proposed host. Publish only `grove/dist/`. Test with two real accounts, including invitation acceptance, revocation, stale edits, sign-out and isolation between trees.
4. **Prepare for public registration.** Test backups and restoration, provide export and deletion controls, review living-relative privacy, monitor abuse and verify the existing family site still works.

## Repository handoff

At the time of this summary, local `main` and the GitHub default branch both pointed to `f3d68ac`. The earlier preview was published in `d529e09`. Eight subsequent Grove files were staged but uncommitted, including the shared-project configuration, SQL changes, build script and login tests. The live database is ahead of the committed schema. Review `git diff --cached` before the next commit.

See the [Grove README](grove/README.md) for build and test instructions. The [chart](grove/tree.js), [account and list editor](grove/app.js), and [build configuration](grove/build.mjs) are the main files for the next session.
