# How You Like Them Apples

An apple recipe and community site: recipes with search and filters, free member accounts that unlock members-only recipes, favorites, "I made it" ratings and tips, recipe submissions with photos and an editor review queue, a blog, Our Faves, newsletter signup, a contact form, RSS and dark mode.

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
| `GA_PROPERTY_ID` | GA4 property ID (numbers only) for the Admin → Analytics page | not set (page shows setup note) |
| `GA_CLIENT_EMAIL` / `GA_PRIVATE_KEY` | Google service account with Viewer access to that property. Paste the key with `\n` for line breaks. | not set |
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
| `/admin` | Back office for editors and admins (see below) |
| `/blog`, `/blog/:slug` | Blog |
| `/our-faves`, `/about` (with contact form), `/merch`, `/terms`, `/policy` | Content pages |
| `/feed.xml` | RSS feed of recipes and posts |

## Admin

Log in as an editor or admin and open `/admin`. Sections:

- **Overview**: counts, quick actions, and alerts for pending recipes and unread messages
- **Members**: sign-ups and activity (saves and "made it" ratings) over 7 and 28 days, newest members, recent activity
- **Homepage**: the promo band between the hero and the latest recipes (heading, text, button, background image, on/off)
- **Recipes**: search and filter by status; bulk publish, draft, members-only or free, clone, delete; full editor for any recipe
- **Recipe categories** and **Blog categories**: add, rename, reorder, delete (only when unused)
- **Blog**: drafts and published posts with categories and cover images; bulk publish, clone, delete
- **Tags**: rename or merge a tag across every recipe, or remove it
- **Our Faves**: add, edit, hide or delete picks
- **Review queue**: publish (free or members-only) or reject member submissions
- **Ratings & tips**: remove a tip or a whole rating
- **Messages**: contact-form inbox with read and unread, reply by email
- **Newsletter**: subscribers with where they signed up, CSV export
- **Users** (admins only): set roles to member, editor or admin, or remove a member

Roles: members submit recipes for review. Editors manage all content and publish directly. Admins can also delete and change roles. The `OrchardKeeper` account is always an admin.

## Code layout

- `server.js`: public routes, auth, CSRF protection, uploads (exported for Vercel, listens on a port locally)
- `admin.js`: the `/admin` back office
- `db.js`: Postgres schema, categories and search
- `vercel.json`: makes sure the templates ship with the function
- `seed.js`: sample content
- `views/`: EJS templates (`partials/` has the header, footer and recipe card)
- `public/`: served by Vercel's CDN. `public/static/` has CSS, JS and images

## Before going live

- Set `SESSION_SECRET` and `ADMIN_PASSWORD`. Recipe photos are limited to 4 MB because Vercel caps uploads at 4.5 MB.
- Have the Terms and Privacy pages reviewed. They're placeholders.
- Connect the newsletter list to an email service, and point Merch at a real store.

## Analytics events

The site pushes these events into the Google Tag Manager `dataLayer`, and the GTM container forwards them to GA4. They fill the tables on **Admin → Analytics**.

| Event | When | Params |
| --- | --- | --- |
| `newsletter_signup` | Footer or profile newsletter signup succeeds | `source` |
| `form_fill` | Newsletter, sign-in email, new member, "I made it" rating, contact form | `form_name`, `source`, `intent`, `method`, `recipe_id` |
| `sign_up_start` | Sign-in / join email sent | `method`, `intent` |
| `login_complete` | Any sign-in finishes | `method` |
| `signup_gate` | Members-only recipe viewed signed out, or a Join / Sign-in link clicked | `intent`, `recipe_id`, `path` |
| `save_recipe` / `unsave_recipe` | Favorite toggled | `recipe_id` |
| `cook_log` | "I made it" rating saved | `recipe_id`, `rating` |
| `button_click` | Save, I made it, Join / Sign-in links, anything with `data-track="Name"` | `button_text`, `intent`, `recipe_id` |

Tag Manager only loads after a visitor accepts analytics cookies in the consent banner (`public/static/js/consent.js`, `loadGtm()` in `views/partials/head.ejs`), so visitors who decline or ignore it are not counted.

Form and server actions are queued in the session (`track()` in `server.js`) and pushed on the next page, so only actions that succeed are counted. `gtm/hylta-conversion-events.json` holds the matching GTM tags, triggers and variables (import with **Merge**). In GA4, register `button_text`, `form_name`, `source` and `intent` as event-scoped custom dimensions so the admin tables can group by them.
