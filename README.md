# Courrel status

The status page at **https://status.courrel.com**.

It runs entirely outside Courrel's own server, so it keeps working when that server is down.

## How it works

- **The checker** (`scripts/check.mjs`) runs on GitHub Actions every 15 minutes (`.github/workflows/check.yml`).
  It checks each service in `checks.json` from outside, and a service only counts as down after two failed
  tries 15 seconds apart.
- **The results** go to `status.json` on the `data` branch. That branch holds one commit, replaced on each run,
  so the repository doesn't grow. It keeps 90 days of daily uptime counts and outages.
- **The page** (`site/`) is plain HTML, CSS and JavaScript on Vercel. It reads `status.json` when someone opens it,
  so new results never need a new deployment. Vercel only deploys when `site/` or `vercel.json` changes.

## Cost

Nothing. GitHub doesn't charge for its standard runners on public repositories, and the page is a static site
on Vercel's free plan with one deployment per page change.

## Changing what is checked

Edit `checks.json`: each entry has an `id`, `name`, `description`, `url`, and optionally `expectJson` (fields the
answer must contain). Keep every address public: this repository is public, so it holds no secrets.

## Good to know

- GitHub can start scheduled runs a few minutes late when it is busy, so the page says how long ago the last check was.
- GitHub switches off schedules in public repositories after 60 days without activity. The checker updates
  `.keepalive` on the main branch every 30 days to prevent that.
- Days before the page started show as "No data".

The Manrope font in `site/fonts/` is under the SIL Open Font License (`site/fonts/Manrope-LICENSE.txt`).
