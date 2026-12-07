# Goal Quest

Goal Quest is a personal, local-first goals tracker. Organize goals as Main, Major, or Side Quests; nest subquests; track checklist progress; and connect quests with prerequisites.

## Current features

- Create quests with a type, size, optional parent, due date, prerequisites, and checklist.
- Activate up to 15 quests at once, with a limit of 1 active Main Quest and 3 active Major Quests.
- Mark quests complete explicitly, pause them, or archive and restore them.
- Track checklist and direct-subquest completion separately, or set manual progress on a quest without either.
- Save quest data in this browser using `localStorage`.

Quest data is not sent to a server or synced between browsers. Clearing this site's browser data can remove saved quests. JSON backup and restore are not implemented yet.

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

## Deployment

The `main` branch deploys to GitHub Pages through `.github/workflows/deploy.yml`.
In the repository settings, set **Pages → Build and deployment → Source** to
**GitHub Actions**. Each push to `main` runs the unit tests, builds the app, and
deploys it to <https://wang429.github.io/goal-quest/>.
If Pages is enabled after a failed run, use **Actions → Deploy to GitHub Pages
→ Run workflow** to retry immediately.

Vite uses `/goal-quest/` as the production base path for this repository and `/`
for local development.
