<img width="1200" height="588" alt="industria" src="https://github.com/user-attachments/assets/73d06544-1451-4a7f-beed-5a34b5b6a0da" />

# Industry Directory and Job Listings using Mamon-Stack

MariaDB, [Mortred](https://github.com/eyszu/mortred), [Nunjucks](https://github.com/mozilla/nunjucks) Stack

Needs Bun 1.4+ and MariaDB.

```sh
# fresh setup only
sudo mariadb -e "CREATE DATABASE industria;"
sudo mariadb -e "CREATE USER 'asyong'@'127.0.0.1' IDENTIFIED BY 'asyong';"
sudo mariadb -e "CREATE USER 'asyong'@'localhost' IDENTIFIED BY 'asyong';"
sudo mariadb -e "GRANT ALL ON industria.* TO 'asyong'@'127.0.0.1';"
sudo mariadb -e "GRANT ALL ON industria.* TO 'asyong'@'localhost';"

cp .env.example .env
bun install
bun run migrate
bun run dev
```

Open the exact `APP_URL` (form posts from another origin are blocked).
Running `bun run migrate` on an existing database upgrades it; back it up first.
Make yourself an admin after registering: `bun run admin you@example.com`.

## Features

- **Directory:** categories with sub-categories, hours, "open now", radius search, photos, map, claiming, products and services.
- **Reviews:** customer, employee and applicant reviews, helpful/cool votes, owner replies, moderation.
- **Jobs:** filters, plain-language search, recommendations, saved jobs, resumes (text or PDF), alerts with double opt-in.
- **Employers:** post, edit, duplicate, fill, renew and delete jobs; applicant pipeline, private notes, messages; view and click counts.
- **Admin:** review and job queue, claims, unclaimed listings, pay rules per region, search terms.
- **SEO and payments:** JobPosting and LocalBusiness structured data, sitemap, Stripe Checkout (off unless configured).

## Simpler than the spec

- Search is MariaDB substring matching, not Elasticsearch, and results are not ranked by relevance.
- Recommendations and plain-language search are fixed rules, not AI.
- No Redis (sessions are in MariaDB) and no reCAPTCHA (hidden honeypot field and rate limits).
- One map per business; no map of all search results. No geocoding: owners type latitude and longitude.
- Messages do not send email notifications and are not real time.

## Before production

- `src/mail.js` only prints to the terminal. Connect a mail provider.
- Use HTTPS behind nginx, set `TRUST_PROXY=loopback`, remove `NODE_ENV=development`.
- Back up `uploads/` along with the database.
- The scheduler and rate limiter run per process, so do not cluster without changing them.
- Try Stripe in test mode; it has not been run against the real service.

## Tests

With the server running and `.env` pointing at a **throwaway** database: `bun run test`.

### UI
- uses bootstrap4

---

<img width="1672" height="941" alt="Mamon Stack Bakery Poster" src="https://github.com/user-attachments/assets/d8d34ff4-ae8a-45fd-b1be-42abd660efff" />
