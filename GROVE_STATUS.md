# Grove project summary

**[Grove](https://sramij-code.github.io/jayyusifamiytree/preview/) now supports Google sign-in.** A real owner account reached the private library and stayed signed in after a refresh. Guest edits remain temporary.

## Interactive tree language

Signed-in users can choose العربية or English in **Language / اللغة** in the library or chart. Grove saves this preference in Supabase Auth user metadata. Automatic uses English in the library and the owner’s default in the chart. Only the owner can change the shared default under **Open & manage → Tree language settings**. Arabic is the initial chart default. Restoring a chart version restores that shared default and leaves personal preferences alone.

Empty name fields start in the active menu language, then follow the direction of the typed name. Names and notes can use any script. The browser and operating system control the keyboard layout. Some server messages, history entries and the public landing page remain in English.

## Adding earlier generations

Select a person with an empty parent slot. The owner chooses **Add parents** and contributors choose **Suggest parents**. When only one slot is open, the action names the missing parent. Enter one or both names, or pick an existing person from the preceding generation. Leave a slot blank to skip it. The original home person keeps the same ID even when a new generation is added above them. The chart supports separate paternal and maternal branches. Adding both parents records a partnership.

The temporary preview supports adding ancestors. For saved trees the controls appear when the database reports ancestry support. The four-account desktop and mobile tests use simulated sessions with local Postgres and cover both branches, concurrent proposals, previews, approval, ID reuse, undo and read-only access.

## Correcting a child's parents

Adding a spouse leaves existing children’s parent links unchanged. In the interactive tree, select the child and use **Edit parents** as owner or **Suggest parents** as contributor. Choose an existing couple with the same father. Save or send for review. Repeat for each sibling. A proposal stays private to the contributor and owner until approval. Competing changes to the same parent link require fresh review.

Existing installations with the collaboration schema can apply [the ancestor upgrade](grove/upgrades/ancestors.sql) once in Supabase. It was generated with `node grove/parent-upgrade.mjs`. Fresh installations use the updated chart, family and collaboration scripts.

## Five launch steps

| Step | Current state |
| --- | --- |
| Enable Google sign-in | Enabled in Supabase. Grove Family Trees uses an external Google web client and the approved support address. The original client secret was disabled and its replacement is stored in Supabase. |
| Connect the interactive editor | Deployed. New signed-in trees open directly in the chart. Existing populated list trees keep their list editor. |
| Save and reopen | Deployed. Owner edits and undo actions autosave. Revision checks reject stale saves. The chart preserves partnerships, children and generations. |
| Verify sharing | Passed on desktop and mobile with an owner, two contributors and a viewer using simulated accounts and local Postgres. A live test with two authorized Google accounts is still pending. |
| Deploy | GitHub Pages serves Grove under `preview/`. Mobile and desktop checks passed on the live preview. |

## Google status and remaining verification

Google Cloud project `grove-family-trees` is in Testing. The console requires additional branding before switching to Production. [Google documents an exception](https://support.google.com/cloud/answer/15549945) for basic email, profile and OpenID authentication. The observed consent screen requested only name, profile picture and email. Recheck before adding scopes.

The approved Google callback is `https://swwukbafkibgazlzshkr.supabase.co/auth/v1/callback`. Supabase redirects to the exact deployed preview URL. Keep the client secret out of source control.

The live test covered sign-in, the private library and refresh. Use two authorized Google accounts and fictional names to verify hosted chart saves, invitation acceptance, viewer restrictions and revocation. Review branding and publish privacy information before wider promotion.

Grove is the working name for a service where people can build private family trees, invite relatives and use the familiar Jayyusi chart. The initial plan is free membership without billing. No paid infrastructure was added.

## What runs where

| Location | Current behavior |
| --- | --- |
| [Original Jayyusi site](https://sramij-code.github.io/jayyusifamiytree/) | The existing public tree, proposals and edit log remain in place. The family records have not been migrated into Grove. |
| [Public Grove preview](https://sramij-code.github.io/jayyusifamiytree/preview/) | GitHub Pages serves the production build from `preview/`. Guest sessions are temporary. |
| [Grove source](grove/) | The local build includes the interactive chart, a list editor for previously saved list trees only, Google sign-in code and sharing controls. Building locally does not update `preview/`. |
| [Supabase dashboard](https://supabase.com/dashboard/project/swwukbafkibgazlzshkr) | Grove uses the existing `jioussyfamilytree` project. RouteMate was left untouched. |

## What we built

- **Interactive preview.** Both starting a tree and exploring a sample use the original chart engine. It supports Arabic and English search, zoom, pan, branch expansion, adding relatives, renaming, deletion and undo.
- **Account workflow.** The app has Google sign-in through Supabase with PKCE, session restoration and sign-out. The library manages access and the interactive chart saves through the database API. Owners can create trees and invite viewers and contributors by Google email. Owners share the site link manually. Invitations expire after seven days, and owners can revoke access.
- **Pilot limits.** The database allows three owned trees per account, 1,000 people per tree and 25 invitation records per tree. These are Grove product choices. Expired invitations count until revoked.
- **Deployment.** The default build creates a temporary demo. The production build uses the approved shared project and its public browser key. No Google client secret belongs in the repository.

## Database decision and safeguards

Both free Supabase project slots were occupied. We chose to share the existing family project to avoid an upgrade or interrupting RouteMate. The two apps share service quotas, availability and authentication settings.

The [initial migration](grove/schema.sql) was applied successfully. **Do not rerun it on the existing project.** Use incremental migrations for future changes. The private `grove` schema holds `trees`, `people`, `parents` and `access`. Row-level security is enabled. Browser requests go through `public.grove_api`, which checks the signed-in user, a confirmed email and a matching verified Google identity. It enforces owner and viewer permissions, revision checks and ancestry rules.

The original site's anonymous read and insert policies on `proposals` and `ops_log` remain unchanged. Review what those tables expose before launch. Keep Grove records out of those tables and out of the public family data files.

## Deployment and checks

Both [schema.sql](grove/schema.sql) and [chart.sql](grove/chart.sql) have been applied. Do not rerun either on the shared database. The latter adds private chart documents and the authenticated grove_chart function. Anonymous chart requests returned HTTP 401.

The four-account approval test compares rendered names, person IDs and parent links across all four sessions. It covers a second suggestion left pending, two approvals, mixed decisions, competing renames and four consecutive decisions without reopening the review page. It also advances the viewer’s browser clock to check the one-minute refresh. Local SQL requests run serially, so this checks interaction behavior, not database load or simultaneous transactions.

From grove/ run `npm test`, `npm run test:auth` and `npm run test:sharing` with CHROME set to the Chromium executable. The sharing test uses the production bundle, simulated Google sessions and PGlite. It exercises owner saving, reload, invitation acceptance, viewer access and revocation. It does not use live accounts.

GitHub Pages serves the committed preview directory. Copy the production build there when releasing. The preview shares the original site’s browser origin. A dedicated hostname, backup and recovery, account deletion and a privacy review remain outstanding before wider use.

## Tree library

[manage.sql](grove/manage.sql) was applied once after chart.sql. Anonymous calls to grove_manage returned HTTP 401. My trees shows up to three owned trees per free account. Shared trees appear separately and use no slots. Only owners can rename, duplicate or permanently delete. Copies include saved people and relationships and start private. Deletion requires typing the exact title and removes viewer access. There is no undo.

Run `npm run browser` after building to exercise the controls with temporary data on mobile and desktop. Database tests use isolated records for deletion, stale revisions, limits and access checks.

## Invited contributions

The [family migration](grove/family.sql) was applied once on the shared project. Anonymous requests to grove_family returned HTTP 401. Existing invitations remain read-only.

1. In My trees choose Contributors & viewers, or use Sharing & contributors from the owner’s chart. Refresh access updates the list without clearing your draft. Only accepted invitations count toward active contributor and viewer totals. Adding a person to the chart does not invite them. Enter a Google email, select Contributor and click Invite. Copy and send the Grove link manually. For an existing viewer, revoke and invite again with the new role.
2. The relative signs in and accepts within seven days. Contributors see the whole tree. Select a person, choose Suggest change and send a correction or a new son, daughter or wife for review. Pick the other parent when prompted. On the chart, My suggestions shows the contributor’s pending count and opens their review list. They can withdraw a pending request and see their own recent decisions. Pending changes stay off the shared chart until approval. The owner and the proposer can choose Preview change to see a read-only copy with the affected person marked Pending approval. Use Back to suggestions to return. Spouse additions do not automatically assign parentage to existing children. A stale or resolved suggestion cannot be previewed.
3. Owners can open Review suggestions from My trees or the chart. The chart checks pending counts every 30 seconds while visible. Refresh access also checks for suggestions and preserves invitation drafts. Check the note and person before approving or declining. Approval applies one change to the current chart. A changed target or parent can require a new suggestion. Decline the stale entry and ask the contributor to resubmit.
4. The creator is the admin for that tree. [decisions.sql](grove/decisions.sql) is installed after mail.sql. Owners can use Undo immediately or open Recent decisions to reopen retained declines, including pre-migration declines. Undo approval requires a tracked approval that is still the latest chart change. It restores the exact preceding chart and reopens the suggestion in one transaction. Earlier untracked approvals have no automatic undo. Owner checks, decision IDs, revision checks, queue limits and duplicate checks apply. Reopening does not send a second submission email.
5. Revocation clears that recipient’s pending suggestions and decision history. Approved edits remain. Copies start private with no review queue.

The limits are 10 pending per contributor and 50 per tree. The feature applies to interactive trees. Older list trees support viewers only. Tests use local Postgres and simulated Google accounts. Live verification with two different Google accounts is still pending.

## Multi-contributor review and recovery

[collaboration.sql](grove/collaboration.sql) was installed once after family.sql. Anonymous grove_team calls returned HTTP 401. History starts at installation. Preexisting charts get their first recovery point when next changed.

- Review suggestions highlights competing corrections, stale targets, potential duplicates in the same branch and changes that could invalidate other suggestions. The owner can confirm a warning after checking the family. Name matching uses spelling and diacritics. It does not establish identity or transliterate between scripts. There is no automatic merge.
- Approval rechecks the pending list and tree revision. Refresh the review page when prompted. Changes and restores apply atomically. Contributors can work in parallel without exclusive editing locks.
- Tree & sharing → History & recovery is owner-only. The last 200 activity events include names, actor emails and timestamps. The most recent 10 previous chart versions include the time replaced, person count and a summary of the change. Restoring keeps the tree title, access list and activity. Pending suggestions become stale and must be resubmitted. A restore that changes the chart creates a recovery point itself. Deleting a tree also deletes this history.
- Presence shows only a count for owners and contributors on the same person. Active selections refresh about every eight seconds. Hidden or idle tabs stop reporting and unrefreshed indicators expire after 25 seconds. Revoking access clears presence and the suggestion list for that account. Owner activity and saved chart versions remain subject to the limits above.
- Local browser checks use an owner and two independent simulated contributor accounts on desktop and mobile. A separate local PostgreSQL 17 test with independent connections verified simultaneous submission, competing approvals, queue changes and restore racing with a chart save. The browser suite checks spouse proposals across reload, withdrawal, decline, approval, contributor privacy and publication, then submits child suggestions with the new spouse selected. Automated tests use simulated accounts. The live pilot confirmed receipt of a contributor proposal and owner notification. The live approval step remains with the owner.

## Invitation delivery

[mail.sql](grove/mail.sql) and [brevo.sql](grove/brevo.sql) are installed. Automatic sending is **on** as of January 1, 2027. Brevo Free phone and sender verification are complete. Supabase Vault holds the sender and restricted transactional email key. The grove-mail job runs every two minutes. Brevo confirmed delivery of one approved invitation. Live suggestion notification delivery remains untested. Rotate the key before January 1, 2028 or after 90 days of inactivity if expired. The owner can use Compose email to open a prefilled message in their mail app. Copy link now points at the specific tree. Google authentication and explicit acceptance are still required. No prior invitation will be emailed automatically.

Supabase Cron and the http extension are installed. The database role could not revoke public read access to the pg_net request queue. Grove uses direct HTTPS from the scheduled procedure so credentials and messages never enter that queue. On a fresh project, enable Cron and run `create extension if not exists http with schema extensions;` before installing the worker.

For a fresh deployment, complete Brevo phone verification and verify the sender and mailing address on the free plan. Store the sender email as grove_sender and the API key as grove_brevo_key in Supabase Vault. Never place credentials in Git, chat, the browser bundle or SQL history. Run [enable-mail.sql](grove/enable-mail.sql) once as the database administrator. Confirm delivery with an authorized test recipient. To pause, set grove.mail_settings.enabled to false and unschedule the grove-mail Cron job.

The queue allows up to 80 messages in a rolling day across Grove, 20 per owner and three invitation emails per recipient. Invitations have a 10-minute cooldown. Suggestion notifications are grouped by owner address over 15 minutes. Delivery checks stop after five polls. Sent means the provider accepted the request. Delivered requires a matching provider event. Unknown means no reliable receipt. Manual drafts are outside the automatic quotas. Tests use simulated transport and Google accounts.
