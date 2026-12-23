# Lean Bulks 3.0 closed beta

Lean Bulks tracks workouts and body composition. Every new beta account starts with a required assessment. Progress shows weight, skeletal muscle mass and body-fat percentage immediately when entered. If a tester has no measurement for either optional field, the assessment records it as unknown.

- [GitHub Pages](https://mrleanbulks.github.io/lean-bulks/)
- [GitHub Actions](https://github.com/mrleanbulks/lean-bulks/actions)
- [Supabase project](https://supabase.com/dashboard/project/ojwhercrxzvpxvdcuuco)

## Maintain the beta

1. Edit the frontend under `site/` and push to `main`. GitHub Actions prepares the static assets, deploys them to GitHub Pages and runs smoke checks. Update the pinned Supabase browser SDK in `scripts/build-site.sh` when adopting a new release. The project URL and publishable key in `site/config.js` are browser configuration. Keep secret and service-role keys out of the repository.
2. Keep Supabase on **Free** and GitHub Pages on **GitHub Free**. Check Supabase **Usage** for database storage, file storage and egress. Supabase Free pauses inactive projects. Restore a paused project through its dashboard and recheck sign-in. Review visitor and app usage before opening enrollment.
3. In Supabase **Authentication → Users**, create one account per tester. Keep new-user signups and anonymous sign-ins off, and keep email confirmation on. Start with test-only data. Supabase’s default email service is limited to team addresses, so have approved testers set their own password through a verified email flow once the project has an approved email sender. Confirm any sender has a free tier before using it. The standard PKCE password reset link should be opened in the browser that requested it.
4. Apply database changes to the beta first. For a new project, run `setup.sql` followed by `supabase/require-member.sql`. The second migration also denies access from Supabase anonymous Auth sessions. Run `supabase/tests/privacy.sql` in the SQL Editor after changing authorization rules. It tests the database with separate identities and rolls back its synthetic rows. Check Supabase Security Advisor and the GitHub Actions result after changes.
5. Back up your own records in **Settings → Export backup (JSON)**. Store exported data securely. To restore tests safely, use a separate beta account. For an account removal, remove its files from the private `lean-bulks-progress` bucket through the Storage API or dashboard, then remove its Auth account. Foreign-key cascades remove its database log and coach snapshots. Only an authorized project administrator should operate the database or search for unlinked storage files. Keep a copy of the previous Git commit so you can revert a failed frontend deploy.
6. On iPhone, open the beta in Safari, tap **Share → Add to Home Screen**, turn on **Open as Web App** if shown, then tap **Add**. Open the icon and sign in. The app needs a connection to sign in and sync. Use Safari for password recovery if the email app opens links outside the installed web app.

## Privacy checks before expanding access

To run `tests/accounts.mjs` in GitHub Actions, store credentials for two confirmed, disposable users in the `LEAN_BULKS_TEST_ACCOUNTS` repository secret. Use a JSON array with one email and password object per user. Remove the secret and users after testing. The check uses no administrator key and restores any saved test-account entries when it finishes.

- Use two independently signed-in test accounts and a signed-out browser. Complete onboarding as each account, record distinct measurements and a workout, and verify it survives a fresh login. Confirm each account sees its own records. Include measured values, unknown optional values, and an invalid baseline. A coach can see an explicitly shared summary only.
- Upload a sample gallery photo from one account, confirm it loads after a fresh login, and verify the second account and a signed-out request cannot read its authenticated Storage path. Delete the photo, verify it leaves the gallery, then confirm the Storage file is removed.
- Confirm live email confirmation and password recovery. On an actual iPhone, check that the icon launches as a standalone app, signing in succeeds, the entire questionnaire fits, and an entry survives closing and reopening the app.
- Keep closed beta while those hosted checks remain open. Supabase project administrators have administrative access to the database and files. Only share access with intended project administrators.

[Supabase Free plan](https://supabase.com/pricing) · [Supabase email delivery](https://supabase.com/docs/guides/auth/auth-smtp) · [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) · [iPhone web apps](https://support.apple.com/guide/iphone/iphea86e5236/ios)
