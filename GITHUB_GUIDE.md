# Publishing to GitHub & sharing with a teammate

## Part 1 — Push the project to GitHub (Windows / PowerShell)
1. **Install Git** from https://git-scm.com/download/win, reopen PowerShell, check `git --version`.
2. **One-time identity**
   ```powershell
   git config --global user.name  "Your Name"
   git config --global user.email "you@example.com"
   ```
3. **Go to the project root** (the folder containing `server.js`)
   ```powershell
   cd "C:\Users\Dell\Desktop\Pranav's Files\Work_Files\Glowtronics\Glow_Dsh-2"
   ```
4. **Make sure `.gitignore` exists** (included in this zip) — it keeps `.env` and `node_modules` out of Git. Do this BEFORE the first commit.
5. **Create the local repository and check what will be uploaded**
   ```powershell
   git init
   git add .
   git status
   ```
   `git status` must NOT list `.env` or `node_modules`. If it does, stop and fix `.gitignore`.
6. **First commit**
   ```powershell
   git commit -m "Initial commit: Glowtronics sales dashboard"
   ```
7. **Create the empty repo on GitHub**: github.com → **+** → **New repository** → name e.g. `glowtronics-sales-dashboard` → choose **Private** → leave "Add README / .gitignore / license" **unticked** → Create.
8. **Connect and push** (copy the URL GitHub shows)
   ```powershell
   git branch -M main
   git remote add origin https://github.com/<your-username>/glowtronics-sales-dashboard.git
   git push -u origin main
   ```
   A browser window asks you to sign in to GitHub the first time.
9. **Verify** on github.com: you should see `server.js`, `public/`, `routes/` … and **no `.env`**.
10. **Everyday workflow**
    ```powershell
    git add .
    git commit -m "Describe the change"
    git push
    ```

### If `.env` was pushed by mistake
```powershell
git rm --cached .env
git commit -m "Stop tracking .env"
git push
```
The password is still in Git history, so **rotate it** in Atlas (Database Access → Edit user → new password) and update your local `.env`.

## Part 2 — How a teammate gets access
The data lives in YOUR MongoDB, not in GitHub. GitHub only holds the code. Pick one:

**A. Teammate runs it locally against your database (recommended)**
1. Atlas → **Database Access** → **Add New Database User** → username/password for them → role **Read** on your database only.
2. Atlas → **Network Access** → **Add IP Address** → their IP (`0.0.0.0/0` only for short tests).
3. Send them their connection string through a secure channel (password manager / Signal — never GitHub, never e-mail plain text).
4. GitHub → repo → **Settings → Collaborators → Add people**.
5. They run:
   ```powershell
   git clone https://github.com/<your-username>/glowtronics-sales-dashboard.git
   cd glowtronics-sales-dashboard
   npm install
   copy .env.example .env      # then paste MONGODB_URI + DB_NAME
   npm run dev
   # second terminal
   npx http-server public -p 5500 -c-1
   ```
   Updates later: `git pull`.

**B. Host it so people just open a URL** — deploy the backend (Render / Railway / Fly.io) with `MONGODB_URI`, `DB_NAME`, `CORS_ORIGIN` as environment variables, serve `public/` (static host or from Express), and point `API_BASE` in `public/js/app.js` at the deployed API. ⚠ The app has no login: add authentication before exposing real customer data.

**C. Give them a copy of the data** — Compass → collection → **Export Collection** (JSON) → they **Import** it into their own local MongoDB or free Atlas cluster. Do not commit data files to GitHub.
