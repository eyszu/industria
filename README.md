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
The verification link is saved in `users.verification_link` and printed in the terminal.

Before production: send real mail (`src/mail.js`), add a "resend link" route, use HTTPS
behind nginx with `trustProxy: 'loopback'`, and remove `NODE_ENV=development`.


### Quick Docs

- Registering, including a repeat with the same email, which shows the same message
- Login blocked with 403 before verification, and working after opening the verification link
- Creating a post, viewing it and seeing it on the home page
- Logout, and a 403 for a logout request with no matching origin
- `blog` created as Aria, and the user marked verified with the link still saved
- Behind nginx, set mortred({ trustProxy: 'loopback' }) in src/app.js. Otherwise all visitors share one rate limit.

Didn't test:

- Expired or reused links, wrong passwords or the rate limit
- Whether the old session cookie stops working after logout
- Production setup with HTTPS and nginx

### UI
- uses bootstrap4: https://www.w3schools.com/bootstrap4/bootstrap_get_started.asp

---
<img width="1672" height="941" alt="Mamon Stack Bakery Poster" src="https://github.com/user-attachments/assets/d8d34ff4-ae8a-45fd-b1be-42abd660efff" />
