# Docs website

A Next.js site that publishes this repo's markdown notes. The notes stay where they are: `src/lib/content.ts` reads them from the repo root when the site is built, and every page is prerendered.

```bash
npm install
npm run dev            # http://localhost:3000
npm run build && npm start
npx vitest run         # content tests, run against the real notes
```

- **Content:** the root README becomes "Overview". The `NN-*` project folders are grouped into the tiers the root README uses (01–16, 17–24, 25–34). Repo images are served from `/content/<repo path>`. Set `CONTENT_DIR` to read the notes from another folder.
- **Icons:** edit `src/app/icon.svg`, then run `node scripts/make-icons.mjs`.
- **Vercel:** set Root Directory to `website` and `NEXT_PUBLIC_APP_URL` to the site URL.
- **Docker:** the build context is the repo root, because the notes live outside `website/`:

  ```bash
  cd website && docker compose up --build
  ```
