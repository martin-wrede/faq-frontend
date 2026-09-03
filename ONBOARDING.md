# Client onboarding runbook

Steps from signed order to working client link. Cloud clients: ~30 minutes.
Private clients: ~60 minutes.

---

## A. Cloud client

### 1. Create the tenant

From `kb-ingest`, replace the placeholders and run:

```powershell
Invoke-RestMethod -Uri "https://kb-ingest.framez-mw.workers.dev/admin/tenants" `
  -Method Post -ContentType "application/json" `
  -Headers @{ "X-Admin-Secret" = "<YOUR_ADMIN_SECRET>" } `
  -Body '{"name":"Acme GmbH","slug":"acme"}'
```

Save the returned `api_key` — it is shown only once.

### 2. Deploy the client frontend

In the Cloudflare dashboard: **Workers & Pages → Create → Pages → Connect to Git**,
select the `faq-frontend` repository.

Build settings:
- Build command: `npm run build`
- Output directory: `dist`
- Project name: `faq-acme`

Environment variables (**Settings → Environment variables → Production**):

| Variable | Value |
|---|---|
| `VITE_API_URL` | `https://kb-ingest.framez-mw.workers.dev` |
| `VITE_API_KEY` | the tenant API key from step 1 |
| `VITE_CLIENT_NAME` | `Acme GmbH` |

Deploy. The client's app now works with no Settings dialog.

### 3. Custom domain (optional but recommended)

**Custom domains → Set up a domain** → `acme.leverageloop.io`.
Cloudflare handles the certificate automatically.

### 4. Load their documents

Open the client URL, go to **Documents**, drag in their files.
TXT/MD index immediately; PDF/DOCX need their text pasted (upload individually).

### 5. Verify before handover

- [ ] Ask 3 real questions, confirm answers cite the right documents
- [ ] Check an exact-term search shows the green "Exact match" badge
- [ ] Open the Graph tab — all documents appear as nodes
- [ ] Confirm no Settings button is visible (proves the managed build works)

---

## B. Private client (dedicated instance)

### 1. Provision the server

Hostinger VPS (KVM 4 or better) with Docker, or the client's own hardware.

### 2. Deploy the stack

```bash
cd /docker/faq-local
docker compose up -d
docker compose exec ollama ollama pull llama3.2:3b
docker compose exec ollama ollama pull embeddinggemma
docker compose logs app          # note the generated API key
```

On a machine with a GPU, use `llama3.1:8b` instead and raise
`LLM_CONTEXT_CHUNKS` / `LLM_CONTEXT_CHARS` in `docker-compose.yml`.

### 3. Domain + HTTPS

1. DNS A record: `api-acme.leverageloop.io` → server IP
2. Set that domain in `Caddyfile`
3. `docker compose up -d`, then check `docker compose logs caddy` for
   "certificate obtained successfully"

### 4. Frontend

Same as Cloud step 2, but `VITE_API_URL` = `https://api-acme.leverageloop.io`
and the API key from the server logs.

### 5. Verify

Same checklist as Cloud, plus:

- [ ] `https://api-acme.leverageloop.io/health` returns `status: ok`
      with both models listed
- [ ] First question may take minutes (model loading); second should be quick

---

## Notes

- **API key exposure:** `VITE_` variables are embedded in the built JavaScript
  and readable by anyone who opens the page. The key only reaches that client's
  own documents, which is acceptable for an internal tool — but it is not a
  substitute for user login. Mention this if a client asks.
- **Key rotation:** update the key in D1 (or the server database), then change
  `VITE_API_KEY` in Pages and redeploy.
- **Backups (Private):** the `app_data` Docker volume holds database, documents
  and keys. Back it up.
