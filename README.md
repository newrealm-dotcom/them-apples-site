# How You Like Them Apples

An apple recipe and community site: recipes with search and filters, free member accounts that unlock members-only recipes, favorites, "I made it" ratings and tips, recipe submissions with photos and an editor review queue, a blog, Our Faves, a grow zones guide, an Apple Catch game with a leaderboard, newsletter signup, a contact form, RSS and dark mode.

Colors come from the logo: cream `#FEF1DA`, brown `#441401`, apple red `#FB4225`, leaf gold `#DDC03C`, stem orange `#EE9851`.

## Run it locally

Needs Node 22 or newer.

```bash
npm install
ADMIN_PASSWORD=pick-something npm start
# open http://localhost:3000
```

Locally, with no `DATABASE_URL` set, the site uses PGlite, a built-in copy of Postgres that saves to `data/pg`, so you don't need a database server. Uploaded photos go to `data/uploads`. On first start it creates the tables and loads 14 sample recipes, 3 blog posts and the Our Faves list, plus an admin account called **OrchardKeeper** with the password from `ADMIN_PASSWORD`. Log in as that user to reach `/admin`.

`npm run seed` wipes the recipes, posts and ratings and reloads the samples.

## Deploy on Vercel

1. In Vercel, choose **Add New → Project** and import this GitHub repo. Leave the framework setting as detected (Express) and don't add a build command.
2. In the project's **Storage** tab, add a **Neon** Postgres database and a **Blob** store and connect both to the project. That fills in `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN` for you.
3. In **Settings → Environment Variables**, add `SESSION_SECRET` (a long random string, for example from `openssl rand -hex 32`), `ADMIN_PASSWORD` and `ADMIN_EMAIL`. Add `SITE_URL` once you have a custom domain.
4. Redeploy. The first request creates the tables and loads the sample content.

## Settings (environment variables)

| Variable | What it does | Default |
| --- | --- | --- |
| `DATABASE_URL` | Postgres connection string (Neon adds this) | local PGlite |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token for recipe photos | local folder |
| `SESSION_SECRET` | Signs the login cookie. **Required in production.** | dev value locally |
| `ADMIN_PASSWORD` / `ADMIN_EMAIL` | First admin account. In production no admin is created without it. | random locally / admin@example.com |
| `SITE_URL` | Public URL, used in the RSS feed | Vercel production URL |
| `PORT`, `DATA_DIR`, `UPLOAD_DIR` | Local server settings | `3000`, `./data`, `./data/uploads` |

## Pages

| URL | What it is |
| --- | --- |
| `/` | Hero with search and category chips, latest recipes, join banner, recipe of the day, latest posts |
| `/recipes` | Search (matches titles, tags and ingredients), category, tag, sort, "Load more" |
| `/recipes/:slug` | Recipe with facts, servings scaler, tick-off ingredients, steps, print, save, share, ratings and tips, related recipes. Members-only recipes are locked for visitors. |
| `/recipes/new` | Submit a recipe with a photo (members). Goes to the review queue unless you're an admin. |
| `/login`, `/login?intent=join` | Log in or create a free account |
| `/profile` | "My Orchard": favorites, rated recipes, submissions, bio and newsletter setting |
| `/admin` | Approve or reject submissions, toggle members-only, read contact messages, download subscribers as CSV |
| `/blog`, `/blog/:slug` | Blog |
| `/our-faves`, `/about` (with contact form), `/grow-zones`, `/merch`, `/terms`, `/policy` | Content pages |
| `/game` | Apple Catch game with a shared leaderboard |
| `/feed.xml` | RSS feed of recipes and posts |

## Code layout

- `server.js`: routes, auth, CSRF protection, uploads (exported for Vercel, listens on a port locally)
- `db.js`: Postgres schema, categories and search
- `vercel.json`: makes sure the templates ship with the function
- `seed.js`: sample content
- `views/`: EJS templates (`partials/` has the header, footer and recipe card)
- `public/`: served by Vercel's CDN. `public/static/` has CSS, JS and images; `public/game.html` is the game

## Before going live

- Set `SESSION_SECRET` and `ADMIN_PASSWORD`. Recipe photos are limited to 4 MB because Vercel caps uploads at 4.5 MB.
- Have the Terms and Privacy pages reviewed. They're placeholders.
- Connect the newsletter list to an email service, and point Merch at a real store.
