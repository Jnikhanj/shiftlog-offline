# ShiftLog Offline

An installable, offline-first shift and earnings tracker designed for iPhone and Australian workers.

## Features

- Shift planning, templates, breaks, notes, locations, colours, and estimated earnings
- Configurable weekend, evening, public holiday, and overtime multipliers
- Monthly calendar, entry ledger, income, expenses, and budgets
- Earnings forecasts, goals, statistics, comparisons, and weekly heatmaps
- Light/dark appearance, accent themes, and local custom backgrounds
- JSON backup/restore and CSV export
- No account, server, analytics, or subscription

All information is stored in the browser on the device. Pay figures are estimates only. Australian awards and agreements vary, so rates and multipliers remain user-configurable.

## Run locally

Serve the folder with any static web server, for example:

```sh
python3 -m http.server 4173
```

Open `http://localhost:4173`.

## GitHub Pages

In repository settings, enable Pages using the `main` branch and root folder. The included service worker and relative paths support project Pages URLs.
