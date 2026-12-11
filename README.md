# Notes App

A full-stack notes web application with user accounts. Users register, log in, and manage their personal notes through a clean interface with a sidebar for note navigation and a viewer/editor panel.

**Live demo:** https://webapp-notes.vercel.app/

---

## Features

- **User accounts:** Register and log in with a username and password.
- **Secure authentication:** Passwords are hashed with bcrypt, and sessions use signed JWT tokens that expire after 7 days.
- **Notes management:** Create, read, update, and delete notes.
- **Sidebar navigation:** All of your notes are listed on the left for quick access.
- **Viewer/editor toggle:** Switch between reading and editing on the right.
- **Unsaved-change protection:** The app warns you before you discard edits by switching notes.
- **Keyboard shortcut:** Press `Ctrl+S` (or `Cmd+S` on macOS) to save.
- **XSS-safe rendering:** Note content is inserted as plain text, so HTML in a note cannot execute.
- **Per-user isolation:** Every API request is scoped to the authenticated user, so users only see their own notes.

---

## Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| Frontend | HTML, CSS, JavaScript | Single-page interface with no framework dependencies |
| Backend | Python, FastAPI | REST API with automatic request validation and OpenAPI docs |
| Database | Supabase (PostgreSQL) | Persistent storage for users and notes |
| Authentication | JWT (HS256), bcrypt | Stateless sessions and secure password storage |
| Hosting | Vercel | Serves the static frontend and runs the backend as a serverless function |

---

## Architecture

```
┌──────────────────────┐        HTTPS / JSON         ┌──────────────────────┐
│   Browser            │ ──────────────────────────▶ │   Vercel             │
│   HTML / CSS / JS    │   /api/*  (Bearer JWT)      │   FastAPI function   │
│   (public/)          │ ◀────────────────────────── │   (api/index.py)     │
└──────────────────────┘                             └──────────┬───────────┘
                                                                │ service_role key
                                                                ▼
                                                     ┌──────────────────────┐
                                                     │   Supabase           │
                                                     │   PostgreSQL         │
                                                     │   users, notes       │
                                                     └──────────────────────┘
```

- The browser loads static files from `public/`.
- Requests to `/api/*` are routed by Vercel to the FastAPI function in `api/index.py`.
- The backend talks to Supabase with the `service_role` key. Row Level Security is enabled on all tables, so the database rejects direct access from the public key.
- The JWT stored in the browser's `localStorage` identifies the user on each request.

---

## Project Structure

```
notes-app/
├── api/
│   └── index.py        # FastAPI application: auth, notes CRUD, validation
├── public/
│   ├── index.html      # Auth view and app layout
│   ├── style.css       # Layout and styling
│   └── app.js          # Client state, API calls, editor logic
├── requirements.txt    # Python dependencies
├── vercel.json         # Vercel configuration
└── README.md
```

---

## Database Schema

**`users`**

| Column | Type | Constraints |
|---|---|---|
| `id` | `uuid` | Primary key |
| `username` | `text` | Unique |
| `password_hash` | `text` | bcrypt hash |
| `created_at` | `timestamptz` | Default `now()` |

**`notes`**

| Column | Type | Constraints |
|---|---|---|
| `id` | `uuid` | Primary key |
| `user_id` | `uuid` | Foreign key to `users.id` |
| `title` | `text` | Max 200 characters (enforced in the API) |
| `content` | `text` | Max 100,000 characters (enforced in the API) |
| `created_at` | `timestamptz` | Default `now()` |
| `updated_at` | `timestamptz` | Updated on every save |

An index on `notes(user_id)` keeps per-user queries fast.

---

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/register` | No | Create an account and return a token |
| POST | `/api/login` | No | Verify credentials and return a token |
| GET | `/api/me` | Yes | Return the current user |
| GET | `/api/notes` | Yes | List the current user's notes |
| POST | `/api/notes` | Yes | Create a note |
| GET | `/api/notes/{note_id}` | Yes | Get one note |
| PUT | `/api/notes/{note_id}` | Yes | Update a note |
| DELETE | `/api/notes/{note_id}` | Yes | Delete a note |

Interactive API documentation is available at `/docs` on the deployed backend.

---

## Validation Rules

| Field | Rule |
|---|---|
| Username | 3 to 32 characters, letters, digits, and underscores only |
| Password | 8 to 128 characters |
| Note title | Up to 200 characters |
| Note content | Up to 100,000 characters |

---

## Getting Started

### Prerequisites

- Python 3.10 or newer
- A free [Supabase](https://supabase.com) project
- A free [Vercel](https://vercel.com) account

### 1. Set up the database

1. Create a new Supabase project.
2. Open the SQL Editor and run the schema script to create the `users` and `notes` tables, the index, and the RLS policies.

### 2. Configure environment variables

Create a `.env` file in the project root:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_KEY=your-service-role-key
JWT_SECRET=a-long-random-string
```

Never commit this file or expose the service role key in the frontend.

### 3. Run locally

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
npx vercel dev
```

Open `http://localhost:3000` in your browser.

### 4. Deploy to Vercel

1. Import the repository in the Vercel dashboard.
2. Set the **Root Directory** to the folder that contains `api/` and `public/`.
3. Add `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, and `JWT_SECRET` under **Environment Variables**.
4. Deploy.

---

## Security Considerations

- Passwords are never stored in plain text. They are hashed with bcrypt.
- JWTs are signed with HS256 and expire after 7 days.
- The service role key lives only on the server, and RLS blocks direct client access to the tables.
- Input is validated on the server, not just in the browser.
- Note content is rendered with `textContent`, which prevents stored XSS.

---

## Possible Improvements

- Store the JWT in an `HttpOnly` cookie instead of `localStorage` to reduce exposure to XSS.
- Add rate limiting on `/api/login` and `/api/register`.
- Add search and tags for notes.
- Add automated tests for the API with `pytest` and FastAPI's `TestClient`.
- Add a refresh-token flow instead of a single 7-day token.
