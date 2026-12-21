# Long-Term Stock Screen

Every weekday morning GitHub reads Yahoo Finance, scores about 100 large US companies, and updates a website with charts, earnings and dividend dates, and peer comparisons. No computer needs to be on.

**Privacy:** the website is public. Holdings are never uploaded. You enter them under **My accounts**, and they stay in that browser on that device.

## Set up (about 20 minutes, once)
1. Make a free account at github.com.
2. Click **+** (top right), then **New repository**. Name it `long-term-screen`, choose **Public**, and click **Create repository**. (Free accounts can only publish websites from public repositories.)
3. On the new page, click **uploading an existing file**. Drag in **everything inside** this folder, including the `.github` folder, then click **Commit changes**.
   - Check that the repository shows a `.github` folder. Without it, nothing runs.
4. Go to **Settings**, then **Pages**. Under **Source**, choose **GitHub Actions**.
5. Go to the **Actions** tab. If asked, click to enable workflows. Click **Daily screen**, then **Run workflow**. The first run takes about 15–30 minutes.
6. When it finishes, your site is at `https://YOUR-USERNAME.github.io/long-term-screen/`. Bookmark it on your phone and PC.
7. Open **My accounts**, click **Restore backup**, and choose the accounts backup file. Do this on each device you use.

After that it runs on its own around 5–6 AM Central on weekdays. GitHub sometimes starts scheduled runs late.

## Keeping it current
- **After a trade, deposit or dividend reinvestment,** update shares and cost in **My accounts** and click **Save changes**. At least once a quarter.
- **Download a backup** after changes. Clearing your browser's data would erase the accounts.
- **If the site stops updating,** go to **Actions** and run it by hand. I believe GitHub pauses schedules on public repositories after 60 days with no changes; a run by hand or any edit restarts it.

## Changing the rules
Edit `config.json` on GitHub (click it, then the pencil icon). The next run uses the new rules.
- `universe`: the companies screened. `etfs` and `fallback`: the fallback funds and their order.
- `rules`: limits (`stockCap` 7%, `etfCap` 20%), the 70% growth target, the passing score (70) and the rest.

## Making the site private later
A GitHub website is public even if the code behind it is private, unless you pay for GitHub Enterprise. Options if you want the picks private later:
- Turn off Pages and open the site from your PC instead (download the latest data from Actions).
- Move it to a host with a login, such as Cloudflare Pages with Cloudflare Access (free for small use, as far as I know).
Holdings are already private either way.

## Limits
- Yahoo has no official data service. This reads what its website uses, which Yahoo says is for personal use. It can slow down or block requests; the build retries, uses saved data when needed, and the site shows a warning.
- Company financials are refreshed weekly; prices, earnings dates and dividend dates daily.
- "Check data" means Yahoo's numbers looked missing or impossible. Confirm on the company's own filings.
- The rules and weights are judgment calls and have not been tested against past results. Research only, not investment advice.
- ANT (Anthropic) is not scored, because Anthropic's AI wrote this tool.

## Testing changes (optional, needs Python)
`python tests/test_score.py` checks the scoring rules.
