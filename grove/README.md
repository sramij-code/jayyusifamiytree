# Grove | Private family trees

Grove is a working pilot alongside the public Jayyusi viewer. The name is provisional. No production resources have been provisioned. The sample uses memory only. It does not send data to Supabase. A configured build uses Supabase for signed-in sessions. Never enter real names in the sample expecting to keep them.

## Product decisions

- First release serves a family organizer and relatives. One account can own several private trees and view others. Start with one free plan, no card and no payment processor. Trial limits are 3 owned trees, 1,000 people per tree, 6 parent links per child and 25 invitation records per tree including expired ones. Revoke expired invitations to reuse slots. Review these assumptions after the pilot.
- A focused three-generation view keeps a phone legible. Select a relative to move through the family. Arabic and English names use automatic text direction. Before a broader release add a full Arabic interface with mirrored navigation, disambiguation for identical names, keyboard focus restoration after edits and a zoomable overview.
- An invitation grants access to **everyone** in the tree. The owner shares the app URL directly. The pending invitation exposes the tree title to the recipient and expires after seven days. Acceptance binds access to the verified account ID. Revocation stops new reads. Already received copies cannot be recalled. No public URLs, email delivery, branch privacy or collaborative writes in this pilot.
- Before expanding beyond parent relationships, model partnerships separately and add relationship types for adoptive, biological and other families. Avoid inferring a marriage from shared children. Introduce editor proposals with owner review and revision history before allowing shared writes.

## Why a separate deployment

The current index.html and admin.html load public data/family.js. The checked-in proposals and ops_log policies allow anonymous reads and inserts. Local drafts can override published state. A login over those files would leave the data accessible. Keep the old site and its Supabase project out of this deployment, including their scripts, browser storage and origin. Review existing public data and live policies with the family now. Removing a file later will not retrieve earlier downloads or repository history.

Grove stores each person once per tree. Composite foreign keys prevent links between trees. One authenticated Postgres function checks verified identity and access on each request. Private tables have row security enabled with no client policies. The function runs as the migration owner with an empty search path, so its authorization logic is critical. Never expose the grove schema or grant table permissions to client roles. Writes use tree locks and revision checks. Invalid ancestry cycles are rejected. The browser reloads server state after writes and has no persistent tree draft. A failed response can follow a successful write. Reload before retrying.

## Run and verify

From grove/ using Node 22 and npm, run npm ci, npm test and npm run build. Open dist/index.html for the temporary sample. Run CHROME=/path/to/chromium npm run browser for browser smoke tests. The database suite uses PGlite with simulated auth users and roles. It does not exercise Supabase's API gateway, OAuth or concurrent connections.

## Staging checklist

1. Create a separate [Supabase project](https://supabase.com/pricing). Apply schema.sql once using the SQL editor as the database owner. Keep the grove schema private. Restrict sign-in to [Google](https://supabase.com/docs/guides/auth/social-login/auth-google), disable email/password and anonymous signups. Register Supabase's callback URL in Google and keep the OAuth secret in the dashboard.
2. Set url and key in config.js to the project origin and **publishable** key only. Rebuild. Use a new origin on [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/), root directory grove, build command npm ci && npm run build, output dist. Deploy only that directory. Configure the exact HTTPS root including trailing slash as Supabase Site URL and allowed redirect. Avoid wildcard preview origins.
3. Use two separate browser profiles and test accounts. Verify the login redirect, create, edit, reload, sign out and back in. Invite B, check B sees only the invitation until acceptance, and verify B cannot write. Revoke and refresh B. Test a wrong account, an expired invite and simultaneous edits in two tabs. Confirm no private records appear in static files, analytics or logs.
4. Before real families use it, add tested encrypted backups and restore drills, owner export, tree and account deletion with recovery, consent and living-relative privacy controls, rate limits and abuse monitoring, a strict Content Security Policy and a privacy notice. Review the privileged SQL and test row isolation on hosted staging. Avoid collecting dates, photos, contact details or sensitive notes during the pilot.

## Migration and growth

Keep the existing public tree separate until consent and a migration plan exist. Inventory people, partnerships, unknown parents and unresolved drafts. Import a copy into staging only after supporting those relationships and sizing the plan for the existing family. Preserve source IDs in a mapping, compare counts and ancestry paths, then obtain owner sign-off. Retain a protected rollback copy and plan removal of public files separately.

Start with one shared database. Track database size, egress, active users and p95 read time without logging names or emails. Supabase Free can pause after one inactive week. Upgrade before promising availability or when usage approaches 70% of the current quota. When whole-tree responses become expensive, return indexed family neighborhoods and paginated name search. Load-test a 1,000-person tree first. Add per-owner entitlements and verified billing events only when introducing paid tiers. Preserve read and export access after downgrades.
