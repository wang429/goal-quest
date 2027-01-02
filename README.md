# Goal Quest

Goal Quest is a personal, local-first goals tracker. Organize goals as Main, Major, or Side Quests; nest subquests; track checklist progress; and connect quests with prerequisites.

## Current features

- Create quests with a type, size, optional parent, due date, prerequisites, description, notes, and checklist.
- Show a short description preview on each card; edit notes either in the create/edit dialog or in the focused Notes dialog on each card.
- Use Edit mode to change quest details, reorder, and delete quests. Create quests and update status, progress, checklists, and notes outside Edit mode. Completed quests lock their progress and checklist until reopened.
- Show active quest capacity alongside the completed quest count, with clickable summary cards and subquest lists.
- Complete an active quest from its summary card with the star button and undo it from the toast; quest actions show 10-second toasts with a countdown bar, and recent notifications remain available in the notification tray.
- Expand a quest's `Subquests` chip on its card to jump directly to its subquests.
- Automatically activate a single follow-up quest when its prerequisites complete, or choose from multiple unlocked follow-ups in a prompt.
- Activate up to 15 quests at once, with a limit of 1 active Main Quest and 3 active Major Quests.
- Activate Main Quest subquests under the active Main Quest without using the Main Quest slot.
- Mark quests complete explicitly, pause them, or archive and restore them.
- Display quest size as Small, Medium, or Large.
- Delete quests in any status, choosing to promote their subquests or delete the entire nested group. Prerequisite links to deleted quests are removed, and Undo in the notification restores the deleted quests and affected links.
- View quests grouped by status, with Active expanded by default. Expand or collapse each status group, filter quest types, search by title, and sort within each group.
- In Edit mode, reorder quests with drag-and-drop or move buttons. Drop a quest in another status group to change its status; activation limits and prerequisites still apply. Manual ordering is saved with the local quest data.
- Track checklist and direct-subquest completion separately, or set manual progress while editing a quest without either.
- Save quest data in this browser using `localStorage`.
- Export quests to a versioned JSON backup and restore a validated backup. Restoring replaces the current quest list after confirmation.

Quest data is not sent to a server or synced between browsers. Clearing this site's browser data can remove saved quests, so keep exported backups somewhere safe.

## Feedback

Use the app's **Report a bug** link to open the bug form with the current app
version and build prefilled in its title, or [open a bug report](https://github.com/wang429/goal-quest/issues/new?template=bug_report.yml)
directly. Use [Request a feature](https://github.com/wang429/goal-quest/issues/new?template=feature_request.yml)
for suggestions.
GitHub issues are public, so don't include private goal or quest details.

## Development

```sh
npm install
npm run dev
```

Run the unit tests and production build with:

```sh
npm run test:unit -- --run
npm run build
```

## Versioning and releases

Goal Quest uses Semantic Versioning for application releases. The first MVP is
`0.1.0` (tagged `v0.1.0`). While the app is pre-1.0:

- Increment the patch number for bug fixes, such as `0.1.0` → `0.1.1`.
- Increment the minor number for a feature release, such as `0.1.1` → `0.2.0`.
- Use `1.0.0` when the app is ready to be treated as a stable release.

The version in `package.json` and `package-lock.json` must match the release
tag. This project is a private npm package; versions identify the app releases
and are not published to npm.
The app footer shows the release version and deployment channel (`latest` or `stable`).
Bug report links include the Actions run number and short commit hash when available.

### Make a release

1. Choose the next version using the rules above.
2. Update both package files. For example, to prepare the next patch:

   ```sh
   npm version 0.1.1 --no-git-tag-version
   ```

3. Verify the changes:

   ```sh
   npm run test:unit -- --run
   npm run build
   ```

4. Commit the updated `package.json` and `package-lock.json`, then push the
   commit to `main`. For example:

   ```sh
   git add package.json package-lock.json
   git commit -m "Release v0.1.1"
   git push origin main
   ```

5. Wait for the **Deploy to GitHub Pages** workflow to succeed. Every push to
   `main` runs tests, builds the app, and updates the latest site. Publishing
   the GitHub Release then updates the stable site and root URL.
6. In GitHub, open **Releases → Draft a new release**. Choose the matching tag
   (for example, `v0.1.1`), or create it there if it does not exist. Set the
   target to `main`, add a release title and notes, then publish the release.

## Deployment

The GitHub Pages workflow builds three channels:

- <https://wang429.github.io/goal-quest/latest/> follows the latest `main` build.
- <https://wang429.github.io/goal-quest/stable/> follows the latest published,
  non-prerelease GitHub Release.
- The root URL mirrors stable once a stable release exists. Before the first
  stable release, it follows `main`; `/stable/` shows a notice linking to latest.

Pushes to `main` update latest. Publishing a non-prerelease GitHub Release
updates stable and the root URL. Prereleases do not change stable.
In the repository settings, set **Pages → Build and deployment → Source** to
**GitHub Actions**.
If Pages is enabled after a failed run, use **Actions → Deploy to GitHub Pages
→ Run workflow** to retry immediately.

The workflow builds each channel with its own Vite base path and sets the
matching footer label. Local development defaults to the `latest` label and uses `/`.
