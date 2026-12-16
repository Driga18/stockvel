# StokvelHub

A web app for running a stokvel (savings club): monthly subscriptions, member loans with interest, reports and a year-end projection. Every rand goes onto a **shared, tamper-evident ledger** that every member can read, and members get **WhatsApp notifications**.

- **Frontend:** React + TypeScript (Vite)
- **Backend:** Supabase (Postgres, Auth, Storage, Realtime, Edge Functions)
- **Notifications:** WhatsApp Cloud API (Meta)

---

## 1. How the "blockchain-style" ledger works

There is no cryptocurrency and no mining. You get the useful part of a blockchain (a shared record that nobody can quietly change) at no extra cost:

| Protection | How |
|---|---|
| **One shared record** | Every payment, loan payout, repayment, interest and expense becomes a row in `ledger_entries`. Every member can read the whole ledger. |
| **Chained fingerprints** | Each row stores `hash = SHA-256(previous hash + this entry's details)`. If one old amount is changed, its fingerprint and every fingerprint after it stop matching. |
| **Append-only** | Database triggers block `UPDATE`, `DELETE` and `TRUNCATE` on the ledger. Mistakes are fixed with a new *adjustment* entry, so the history stays visible. |
| **Only through the rules** | Rows can only be added by database functions (`post_ledger_entry`). The app cannot insert ledger rows directly. |
| **Verify it yourself** | The **Shared ledger → Verify the whole chain** button recomputes every fingerprint in the member's own browser, so members don't have to trust the server. |
| **Outside copy** | Officials send a monthly **checkpoint** (latest entry number + fingerprint) to every member on WhatsApp. If the database were ever rebuilt with false history, it would no longer match the checkpoint that members already have on their phones. |
| **Two-person rule** | Nobody can confirm their own payment. The chair or secretary approves a loan, and only the treasurer can pay it out. The treasurer can't pay out a loan they approved or one made to themselves. |

---

## 2. Try it without setting anything up (demo mode)

```bash
npm install
npm run dev            # requires .env.local for Supabase; otherwise shows setup instructions
```

Demo mode is opt-in only: set `VITE_DEMO=true` in `.env.local` to run 12 months of sample data for a 12-member stokvel. Without Supabase credentials and without opting into demo mode, the app shows the real sign-in screen with connection instructions; it does not sign in to sample data. Run the app through Vite (`npm run dev`) or your production host; do not open `index.html` directly or use `dist-demo/index.html` for the real app.
- Use **"act as"** in the sidebar to switch between a member, the treasurer, the chair and the secretary.
- On the Shared ledger page, the 💀 button secretly changes an amount. **Verify** then catches it.

`npm run build:demo` builds a single self-contained file at `dist-demo/index.html`, which you can open or share as a demo.

---

## 3. Set up the real system

### 3.1 Supabase project
1. Create a project at <https://supabase.com>. Choose the region nearest South Africa that is offered.
2. **SQL Editor:** run `supabase/migrations/0001_init.sql`.
3. **SQL Editor:** run `supabase/migrations/0003_self_service_membership.sql` to enable verified-email self-joining and set the default 20% monthly loan rate for existing default-rate societies.
4. **SQL Editor:** run `supabase/migrations/0004_password_accounts_and_usernames.sql` to add stokvel-unique usernames and password-account support.
5. **SQL Editor:** run `supabase/migrations/0005_authenticated_table_grants.sql` to grant signed-in members the table privileges required by the app's row-level security policies.
6. **SQL Editor:** run `supabase/migrations/0006_treasurer_elections.sql` to enable private, binding Treasurer elections and prevent direct Treasurer role changes.
7. Edit `supabase/seed.sql` with your society name and the agreed initial Chairperson and Secretary (names, usernames, e-mails, WhatsApp numbers), then run it once as the project administrator. The initial Chairperson is a one-time bootstrap; do not make members administrators in the app. The seed intentionally does not assign a Treasurer—the members elect one in the app.
   - If your society was already seeded, do not run the seed again. Use Supabase's Table Editor once to set the agreed active member's role to `chair` (and, if needed, another agreed member to `secretary`). The Chairperson/Secretary can then start the election from **Members**.
7. In **Authentication → URL Configuration**, set the Site URL to your app URL. For local development, add `http://localhost:5173/**` to the Redirect URLs list; also add your production app URL.
8. In **Authentication → Providers → Email**, enable email sign-in and email confirmation. Members create a password and confirm their email; returning members sign in with email and password.
9. Seeded members create an account with their seeded e-mail; additional users can join as ordinary members from the sign-in page.

### 3.2 Frontend
On Windows PowerShell, from the project folder:
```powershell
Copy-Item .env.example .env.local
# Edit .env.local and set the URL and public anon/publishable key from Supabase → Project Settings → API Keys
npm install
npm run dev             # local development; sign-in is the first page
```
For production, set the same `VITE_SUPABASE_URL` and public anon/publishable key as hosting environment variables, keep `VITE_DEMO=false`, then run `npm run build` (output in `dist/`). Host `dist/` on any static host (Netlify, Vercel, Cloudflare Pages, or Supabase hosting). Restart the Vite server after changing `.env.local`.

The anon/publishable key is intended for browser apps; never use or expose the Supabase service-role key in the frontend.

The app always checks for a Supabase session before rendering private pages; signed-out users see sign-in first. Members sign in with their verified email and password. On first account confirmation, the app links their login to a member record (`claim_membership`). New members choose **Join a stokvel**, enter the exact stokvel name and their details, create a username and password, then confirm their email; self-joining always creates a regular member account. Members who previously used an email sign-in link can use **Forgot password?** to set a password and username; after saving, they are signed out and must sign in with the new password. Role permissions are enforced by Supabase row-level security and database functions, not only by hiding buttons in the UI.

### 3.3 WhatsApp bot
1. In **Meta for Developers**, create an app → add **WhatsApp**. Note the following:
   - *Phone number ID*
   - a **permanent access token** (System User in Business Settings)
   - the **App secret** (App settings → Basic)
2. In **WhatsApp Manager → Message templates**, create these templates. Use category *Utility* and language *English*. The body text is in `src/lib/templates.ts`:
   - `payment_confirmed`
   - `payment_rejected`
   - `loan_approved`
   - `loan_rejected`
   - `loan_disbursed`
   - `repayment_confirmed`
   - `ledger_checkpoint`

   Wait for Meta to approve them.
3. Deploy the functions and set the secrets:
   ```bash
   supabase login && supabase link --project-ref YOUR-PROJECT
   supabase secrets set WHATSAPP_TOKEN=... WHATSAPP_PHONE_NUMBER_ID=... WHATSAPP_APP_SECRET=... \
                        WHATSAPP_VERIFY_TOKEN=any-long-random-text CRON_SECRET=another-long-random-text
   supabase functions deploy whatsapp-notify  --no-verify-jwt
   supabase functions deploy whatsapp-webhook --no-verify-jwt
   ```
4. In Meta → WhatsApp → **Configuration → Webhook**:
   - Callback URL: `https://YOUR-PROJECT.supabase.co/functions/v1/whatsapp-webhook`
   - Verify token: the value of `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to **messages**.
5. Edit and run `supabase/migrations/0002_whatsapp_cron.sql`. It sends queued messages every minute.

**What the bot does**
- **It sends** payment confirmations and rejections, loan approvals, payouts, repayment receipts and the monthly ledger checkpoint.
- **Members can text it:**
  - `BALANCE`
  - `LEDGER`
  - `STATEMENT`
  - `HELP`

  It only answers numbers that belong to a registered, active member.

---

## 4. Who can do what

| Action | Member | Treasurer | Chair | Secretary |
|---|:-:|:-:|:-:|:-:|
| See the whole ledger, reports, member list | ✓ | ✓ | ✓ | ✓ |
| Record own payment / apply for loan / record repayment | ✓ | ✓ | ✓ | ✓ |
| See everyone's payments and loans | | ✓ | ✓ | ✓ |
| Confirm or reject payments and repayments (not own) | | ✓ | ✓ | |
| Approve or decline loans (not own) | | | ✓ | ✓ |
| Pay out approved loans (not own, not one they approved) | | ✓ | | |
| Record expenses, payouts, adjustments | | ✓ | | |
| Add members, manage roles other than Treasurer | | | ✓ | ✓ |
| Nominate yourself for Treasurer (active ordinary members only) | ✓ | | | |
| Cast one private Treasurer vote | ✓ | ✓ | ✓ | ✓ |
| Start/close an election or start a tied runoff | | | ✓ | ✓ |
| Publish a ledger checkpoint to WhatsApp | | ✓ | ✓ | ✓ |

These rules are enforced **in the database** (row-level security and checks inside the functions), not just hidden in the app.
Treasurer votes are unreadable while an election is open; only the voter's own ballot can be checked. Results become visible after the seven-day period is closed, and a tie requires a runoff limited to the tied candidates. The election result changes the Treasurer role; Chairperson and Secretary cannot assign or override it.

---

## 5. POPIA notes
- Members choose WhatsApp messages themselves (**My profile → consent tick box**). Nobody is messaged without opting in.
- Proof-of-payment files are in a private storage bucket. Only the member, the treasurer and the chair can open them.
- Members see each other's **names and amounts** on the ledger, because that is the point of transparency. Phone numbers and e-mails are shown only to officials in the app.
- Tell members this when they join. Appoint an information officer (usually the secretary).

## 6. Running costs (approximate)
- **Supabase Free plan:** enough for a stokvel of up to a few hundred members. The Pro plan is about US$25/month if you outgrow it.
- **WhatsApp:**
  - Replies to members who message the bot within 24 hours are free.
  - Business-initiated *utility* template messages are charged per message by Meta, at a few cents per message for South Africa.
  - Check Meta's current rate card.
- **Hosting the frontend:** free on Netlify, Vercel or Cloudflare Pages.

## 7. Project layout
```
supabase/migrations/0001_init.sql      tables, ledger, rules, RLS, storage
supabase/migrations/0002_whatsapp_cron.sql
supabase/migrations/0006_treasurer_elections.sql private ballots, results, and election-only Treasurer assignment
supabase/seed.sql                       your society and officials
supabase/functions/whatsapp-notify      sends queued template messages
supabase/functions/whatsapp-webhook     answers BALANCE / LEDGER / STATEMENT / HELP
src/lib/hash.ts                         browser-side chain verification
src/lib/supabaseApi.ts / demoApi.ts     real backend / in-browser demo backend
src/pages/                              Overview, Payments, Loans, Shared ledger, Reports, Members, WhatsApp, Profile
```

## 8. Tested
- **Database:** the schema was run on Postgres (PGlite) with workflow tests. These covered:
  - payments posted with chained hashes;
  - a member blocked from confirming their own payment;
  - the chair blocked from paying out;
  - a loan paid out and repaid with interest;
  - edits to the ledger refused;
  - a tampered row caught by `verify_ledger`;
  - the browser hash matching the database hash byte for byte.
- **WhatsApp webhook:** checked for the verification handshake, rejection of bad signatures, and replies.
- **Not yet tested:** a live Meta account and a hosted Supabase project.
