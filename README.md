# LifeSpace Planner

A Next.js 16 App Router app: whiteboard, Kanban, dashboard and settings, with a phone layout (Kanban and Today tabs).

## Sign-in (Google only)

Sign-in uses Auth.js v5 (`next-auth`) with the Google provider and JWT sessions. There is no database and no adapter; the session lives in a signed cookie. Google is the only way in, and the first successful Google login creates the person's workspace.

Sign-in is **on** only when all of these are set, and `AUTH_DISABLED` is not `true`:

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Signs the session cookie. Generate one with `openssl rand -base64 32`. |
| `AUTH_GOOGLE_ID` | Google OAuth client ID. |
| `AUTH_GOOGLE_SECRET` | Google OAuth client secret. |
| `AUTH_URL` | The public origin, for example `https://lifespace-planner-production.up.railway.app`. **Update it when a custom domain is attached.** |
| `AUTH_TRUST_HOST` | Set to `true` on Railway (the app sits behind a proxy). The app already trusts the host; this is the matching Auth.js setting. |

Optional:

| Variable | Purpose |
| --- | --- |
| `ALLOWED_EMAILS` | Comma-separated list. When set, only these emails may sign in (case-insensitive). Others see "This account is not allowed." The check runs in the sign-in callback and again on every request. |
| `OWNER_EMAIL` | The person who inherits the existing single workspace on the first signed-in deploy (see below). |
| `AUTH_DISABLED` | Set to `true` to switch sign-in off even when the Google variables are set. |
| `CARDS_API_KEY` | Secret for `GET /api/workspace/cards` (`X-API-Key` header). If unset, the endpoint always returns 401. Not used by the UI. |
| `CARDS_API_USER_ID` | The user folder id (the Google account id) that these keys may read and write. If unset or not a usable id, the cards API returns 503 after a valid key. |
| `CARDS_API_WRITE_KEY` | Secret for the cards write routes (`X-API-Key`). If unset, every write route returns 401. Separate from `CARDS_API_KEY`: the read key cannot write, and the write key cannot read through `GET`. Not used by the UI. |

When on, every page and every `/api` route needs a session, except `/signin`, `/api/auth/*` and Next static assets. Pages redirect to `/signin?callbackUrl=...`; API routes answer `401` with `{ "error": "unauthorized" }`.

### Cards API (read-only, for scripts and LLMs)

`GET /api/workspace/cards` lists one person's live cards (whiteboard notes and kanban tasks; trash and archive are left out) as `{ cards: [...] }`. Add `?type=mission`, `backlog` or `day-task` to filter. Each card has `id`, `type`, `title`, `content`, `position`, `hashtags`, `suggested_hashtags`, `boardId` and `columnId`. `suggested_hashtags` are suggestions only and are never written to the workspace.

The route is sessionless and fails closed: it needs the `X-API-Key` header to match `CARDS_API_KEY` (401 otherwise, including when the variable is unset) and `CARDS_API_USER_ID` to name the folder to read (503 otherwise). It reads one file and writes nothing: no seed copy, no new folder. `proxy.ts` lets only this exact path through without a session; every other route is guarded as before. The UI never calls it.

### Cards API (write, for scripts and LLMs)

| Route | What it does |
| --- | --- |
| `POST /api/workspace/cards` | Creates a card. `type` is `mission` (whiteboard note), `backlog` or `day-task` (kanban task; `columnId` is required). Answers `201`. |
| `PATCH /api/workspace/cards/{id}` | Changes `title`, `content`, `color`, `hashtags` or `position` of a live card. A kanban card has only `title` and `hashtags`. |
| `POST` / `DELETE /api/workspace/cards/{id}/tags` | Adds or removes one hashtag, body `{ "tag": "want" }`. Adding a tag the card has, or removing one it lacks, changes nothing and keeps the revision. |
| `POST /api/workspace/cards/{id}/to-kanban` | Turns a whiteboard card into a kanban task, body `{ "boardId", "columnId" }`. |
| `PATCH /api/workspace/kanban/{id}` | Moves or reorders a kanban card, body `{ "boardId", "columnId", "beforeId" }`, with the same column limits and Done rules as the board. |

There is no route that deletes a card. Trash and archive cards answer `404`.

**Access.** The routes are sessionless and fail closed. They need `X-API-Key` to match `CARDS_API_WRITE_KEY` (401 otherwise, including when the variable is unset). The read key `CARDS_API_KEY` is never accepted here. `CARDS_API_USER_ID` names the folder (503 if unusable). `proxy.ts` lets through only `/api/workspace/cards`, `/api/workspace/cards/*` and `/api/workspace/kanban/*` without a session; `/api/workspace` and every other route stay guarded. The UI never calls these routes.

**Revision.** Every write must say which revision it is based on, with an `If-Match` header (`5` or `"5"`) or an `expectedRevision` field in the JSON body. Without one the answer is `400`. If it is not the current revision the answer is `409` with `{ "error", "revision" }`: read the cards again and retry. A success returns the new `revision` and the changed `card`. Writes use the same temp-file-and-rename step as `PUT /api/workspace`. A missing file starts from an empty workspace (never the sample story). Bodies over 16 KiB are refused.

```sh
curl -X POST "$BASE_URL/api/workspace/cards" \
  -H "X-API-Key: $CARDS_API_WRITE_KEY" \
  -H "If-Match: $REVISION" \
  -H "Content-Type: application/json" \
  -d '{ "type": "day-task", "title": "Water the plants", "columnId": "today" }'

curl -X POST "$BASE_URL/api/workspace/cards/$CARD_ID/tags" \
  -H "X-API-Key: $CARDS_API_WRITE_KEY" \
  -H "Content-Type: application/json" \
  -d "{ \"tag\": \"home\", \"expectedRevision\": $REVISION }"
```

**`to-kanban` is a move, not a copy.** The whiteboard card leaves `notes` and a new task with a new `t-...` id is added; its `fromCard` keeps the origin marks. The old id then answers `404`. It answers `422` when the note has no text, when other cards hang under it on the goal map, or when the target column is full.

**The Today limit is a per-board setting (default 4).** It is set in the column editor of each board and stored in that column's `limit`. The write API honours it: moving or converting a card into a full column answers `422`. Lowering the limit below the current count never moves or deletes a task; the column just refuses new ones until it is under the limit again.

**Open tabs.** A signed-in tab does not poll. After an API write, reload the app to see the change. A tab that tries to save before reloading shows the existing "Data changed in another tab" message.

### Create the Google OAuth client

1. Open Google Cloud Console, then APIs & Services, then Credentials.
2. Configure the OAuth consent screen if you have not yet.
3. Create credentials, then OAuth client ID, type **Web application**.
4. Add these Authorized redirect URIs:
   - `https://lifespace-planner-production.up.railway.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google` (local testing)
   - `https://<your-domain>/api/auth/callback/google` once a custom domain is added
5. Copy the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`.

When a custom domain is attached, add its redirect URI in Google Cloud **and** update `AUTH_URL`.

## Where data lives

| Variable | Purpose |
| --- | --- |
| `LIFESPACE_DATA_DIR` | The data folder. On Railway this is the volume, `/data`. |
| `LIFESPACE_SEED` | Seed workspace used when a person has no workspace file yet. Defaults to `data/workspace.json`. |

- **Auth off** (local `next dev`, Electron, previews without the Google variables, or `AUTH_DISABLED=true`): no sign-in page, no redirects, `/api/*` is open, and everything stays in one place: `{data dir}/workspace.json` and `{data dir}/media`. Electron keeps using its existing macOS data directory.
- **Auth on**: each person gets their own folder, `{data dir}/users/<id>/workspace.json` and `{data dir}/users/<id>/media/`. The id is the Google account id with everything except letters, digits, `_` and `-` removed. Emails are never used in paths.

### One-time move of the old single workspace

On the first signed-in deploy, the old `{data dir}/workspace.json` (and `media/`) is moved, not copied, into one person's folder, then `{data dir}/.legacy-workspace-migrated` is written so nobody else inherits it. Who gets it:

1. the person whose email is `OWNER_EMAIL`;
2. otherwise the first `ALLOWED_EMAILS` person who signs in;
3. otherwise the first person who signs in.

Everyone else starts from the seed.

## Development

```bash
pnpm install
pnpm dev        # auth is off unless the Google variables are set
pnpm test       # Vitest
pnpm exec tsc --noEmit
```
