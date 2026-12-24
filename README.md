# Industry Directory and Job Listings using Mamon-Stack

MariaDB, [Mortred](https://github.com/eyszu/mortred), [Nunjucks](https://github.com/mozilla/nunjucks) Stack

Needs Bun 1.4+ and MariaDB.

```sh
sudo mariadb -e "CREATE DATABASE mortred_blog; CREATE USER 'blog'@'127.0.0.1' IDENTIFIED BY 'change-me'; CREATE USER 'blog'@'localhost' IDENTIFIED BY 'change-me'; GRANT ALL ON mortred_blog.* TO 'blog'@'127.0.0.1'; GRANT ALL ON mortred_blog.* TO 'blog'@'localhost';"
cp .env.example .env
bun install
bun run db:init
bun run dev
```

Open the exact `APP_URL` (form posts from another origin are blocked).
The verification link is saved in `users.verification_link` and printed in the terminal.

Before production: send real mail (`src/mail.js`), add a "resend link" route, use HTTPS
behind nginx with `trustProxy: 'loopback'`, and remove `NODE_ENV=development`.


### Quick Docs

- Registering, including a repeat with the same email, which shows the same message
- Login blocked with 403 before verification, and working after opening the verification link
- Creating a post, viewing it and seeing it on the home page
- Logout, and a 403 for a logout request with no matching origin
- `blog` created as Aria, and the user marked verified with the link still saved

Didn't test:

- Expired or reused links, wrong passwords or the rate limit
- Whether the old session cookie stops working after logout
- Production setup with HTTPS and nginx

### UI
- uses bootstrap4: https://www.w3schools.com/bootstrap4/bootstrap_get_started.asp

---
<img width="1672" height="941" alt="Mamon Stack Bakery Poster" src="https://github.com/user-attachments/assets/d8d34ff4-ae8a-45fd-b1be-42abd660efff" />