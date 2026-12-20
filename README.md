# Setu

**🌐 Use Setu free: [myselfsislam.github.io/setu](https://myselfsislam.github.io/setu/)** · [Guides for Indians in the UK](https://myselfsislam.github.io/setu/guides/)

**Your money bridge from India to the UK.** A free, private money planner for people moving from India to the UK.

![Setu preview](preview.png)

## What it does
- **Home:** take-home pay (England, Wales, Northern Ireland or Scotland), what's in your bank now, what's still to pay and what's left to spend today, in pounds and rupees. One tap hides your amounts on every tab except Spending
- **Spending:** quick logging, by typing, speaking or scanning a bill (a screenshot or photo, read on your device), budgets by category, money in, and a spreadsheet export
- **Bills:** UK bills, India payments and loans by month, marked as paid, with a calendar file for reminders
- **Wealth:** UK ISAs with the shared yearly allowance, investments in India at live prices, statement import (.xlsx or .csv, read on the device), and one net worth in £ and ₹
- **Account (optional):** the same data on your phone and computer, encrypted so only you can read it
- **Backups:** download a backup file and restore it on another device
- **Installable app (PWA):** add to home screen, works offline

**Not in this version yet:** goals and retirement planning, Freedom, Growth, Autopilot, the moving checklist, moving back to India, market news, email drafts and the transfer cost checker. They were in the first version of Setu, a single page removed on 20 December 2026. It's in the Git history as `legacy.html`. Anything saved for them is kept.

## Privacy
No ads, no tracking in the app and no cookies. Without an account, your data stays in your browser. With one, it's encrypted on your device before it's sent, and your password never leaves it. Pictures of bills are read on your device. If you add spending by voice, your browser may send the sound to its maker to turn it into text. See [privacy.html](privacy.html).

## Run it
```
npm ci
npm run dev      # or: npm run build, which writes dist/
```
Pushing to `main` runs the checks and publishes to GitHub Pages.

## Disclaimer
General guidance only, not financial, tax or immigration advice.

## Tests
```
npm run verify
pip install playwright && python -m playwright install chromium
python tests/checklist.py
```
See `MAINTENANCE.md` for the upkeep calendar.
