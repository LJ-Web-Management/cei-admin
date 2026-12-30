# Putting the panel on AWS

One EC2 server is enough. The database is a file on its disk, so run one copy only.

1. **Start a server.** Ubuntu 24.04, `t3.small` (2 GB memory) or larger, 20 GB disk. Allow ports 80 and 443 from anywhere, and 22 only from your own address. Give it an Elastic IP.
2. **Point the name at it.** Add a DNS record of type A, such as `admin.ictraining.us`, with the Elastic IP.
3. **Install Docker and get the code.**

   ```bash
   sudo apt-get update && sudo apt-get install -y docker.io docker-compose-v2 git
   ```

   ```bash
   git clone https://github.com/LJ-Web-Management/cei-admin.git && cd cei-admin
   ```

4. **Add the Course Studio.** This repository is public and the studio is private, so its code isn't here. On a computer that can open the private repository, clone `cei-course-generator` and copy its `src`, `dist` and `package.json` into a folder named `studio` inside `cei-admin` on the server. Without it, everything except the course builder works.
5. **Fill in the settings.** Copy `.env.example` to `.env`, then set the domain, a `MASTER_KEY` and a first password.

   ```bash
   cp .env.example .env && sed -i "s/^MASTER_KEY=$/MASTER_KEY=$(openssl rand -hex 32)/" .env
   ```

   Save a copy of `MASTER_KEY` somewhere safe. A backup is no use without it.
6. **Start it.** The certificate is made automatically.

   ```bash
   sudo docker compose up -d --build
   ```

7. **Sign in** at `https://admin.ictraining.us`. If you kept `admin` / `admin`, change the password now.
8. **Connect the services**: add keys in API keys, add addresses in Sending emails and press “Send a test” on each. New email accounts at Amazon SES start in a sandbox that only reaches addresses you’ve verified, so ask AWS to lift it.
9. **Connect the website**: set `ADMIN_API` to `https://admin.ictraining.us` where cei.ictraining.us is built.

10. **Turn on automatic updates**, described below.

## Search Console and Google Analytics

There's nothing to set up on the server. The Search Console dashboard (`gsc-dashboard`) collects both sets of numbers for cei.ictraining.us with its own Google service account, and sends them to the panel after each daily sync. The Google key never leaves the dashboard.

- **Update now:** in `gsc-dashboard`, open Actions → Sync Search Console data → Run workflow.
- **Nothing arrives:** open the last run there and read the step “Send CEI data to the admin panel”.
- Only that repository's `main` branch is let in. GitHub signs each run, so there's no password to keep.

## Updating

Run this once on the server, inside `cei-admin`. From then on, everything merged into `main` goes live by itself, usually within 10 to 15 minutes.

```bash
git pull && sudo bash ops/setup-updates.sh
```

- A version is installed only after its tests have passed on GitHub.
- An update waits, for up to 6 hours, while a course is being made.
- If a new version doesn't start, the previous one is put back and the new one is skipped until there is a newer version. That brings back the code, not the data, so keep the daily backups below.
- Anyone who can merge into `main` can change the live panel.
- Don't edit the project's own files on the server, or updates stop. `.env`, `studio/` and the data are never touched.

See what the updates did:

```bash
journalctl -u cei-admin-update -n 50
```

Update right now, without waiting:

```bash
sudo systemctl start cei-admin-update
```

Turn automatic updates off:

```bash
sudo bash ops/setup-updates.sh off
```

To update by hand instead:

```bash
git pull && sudo docker compose up -d --build
```

## Backing up

Turn on daily EBS snapshots for the disk, in AWS Backup or Data Lifecycle Manager. To copy the data by hand, stop the panel first so that the file is complete:

```bash
sudo docker compose stop admin && sudo docker compose cp admin:/data ./backup-data && sudo docker compose start admin
```
