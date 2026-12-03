# Sportlab

Sportlab is a Next.js app with a standalone workout, nutrition, and progress interface at `/index.html`. Paid discipline access is attached to a Supabase account and only granted after Ziina confirms payment server-side.

## Local development

```bash
npm ci
npm run dev
```

The app runs at `http://localhost:3000`. Account and payment routes require the server environment variables listed below.

## Render deployment

Create a **new Web Service** from this repository and use the included `render.yaml` Blueprint configuration. Do not replace the existing static site. Configure these values in the Render dashboard as secrets or private environment values; never commit them or paste them into chat:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `ZIINA_API_KEY`
- `ZIINA_WEBHOOK_SECRET`

Before enabling checkout:

1. Apply `supabase/migrations/202603240001_discipline_entitlements.sql` to the Supabase project used by this service.
2. Set the Supabase Auth site URL and allowed redirect URLs for the deployed app. If Vercel is also used, allow its app URL there too.
3. Configure the Ziina webhook to call `https://<render-host>/api/ziina-webhook` and use the corresponding webhook signing secret as `ZIINA_WEBHOOK_SECRET`.
4. Add the deployed domain to the Ziina merchant configuration for embedded checkout. Card and wallet methods, including Apple Pay and Google Pay, are shown only when enabled and supported for the merchant account, domain, browser, and device.
5. For Apple Pay domain verification, obtain the exact association-file contents from Ziina and place them at `public/.well-known/apple-developer-merchantid-domain-association`. The app serves that path as `text/plain`. Do not create a placeholder file; Ziina must approve the actual domain.

`sync: false` in `render.yaml` intentionally requires the secret values to be entered in Render. A deployment without the environment variables or database migration will not support account-based unlocks or checkout.

The Blueprint installs dev dependencies during the build because Next.js needs TypeScript to complete production compilation; the running service still uses `NODE_ENV=production`.

## Checks

```bash
npm run lint
npm run build
```
