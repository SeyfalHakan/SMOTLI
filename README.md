# SMOTLI

Mobile-first web MVP for picking movies, series, anime, and animated films by personal taste.

## What is inside

- One-button recommendation flow.
- Taste memory through ratings, skipped titles, and battle mode.
- Moodboard with rating edits and swipe-to-remove.
- PWA metadata for smartphone installation.
- Static deployment config for Vercel.

## Local preview

```bash
python3 -m http.server 3100 --bind 127.0.0.1
```

Open `http://localhost:3100`.

## Deploy

This folder is static. On Vercel, use:

- Framework preset: Other
- Build command: empty
- Output directory: `.`
