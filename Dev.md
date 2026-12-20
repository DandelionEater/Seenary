# Seenary development

## How it fits together

| Area | Technology | Responsibility |
| --- | --- | --- |
| Desktop interface | React, TypeScript, Vite | Library, discovery, settings, and synchronization |
| Desktop clients | Electron | Windows/Linux shell, tray, window behavior, startup, shortcuts, and updates |
| Hosted API | Node.js, HTTP JSON-RPC | Accounts, sessions, provider OAuth, imports, metadata, and synchronization |
| Data | MongoDB Atlas and browser storage | Cloud accounts and libraries, local cache, and pending device edits |
| Sync worker | Node.js | Background provider pulls and delivery of queued changes |
| Packaging | Electron Builder, GitHub Actions | Windows installer and Linux AppImage, Flatpak, and archive releases |

## Development

### Requirements

- Node.js 24
- npm
- A development MongoDB Atlas database for the cloud stack
- AniList and MyAnimeList application credentials for the OAuth flows you want to test
- Platform build tools when producing native installers

### Install dependencies

```bash
git clone https://github.com/DandelionEater/Seenary.git
cd Seenary
npm ci --prefix backend
npm ci --prefix frontend
```

Copy [`backend/.env.example`](backend/.env.example) to `backend/.env`. Set the `MONGODB_*`
values for your development database and generate a `TOKEN_ENCRYPTION_KEY`. Supply the provider
client IDs and secrets for the OAuth flows you need. Register the callback URLs that match your
local configuration. The Atlas launcher defaults to
`http://127.0.0.1:37645/auth/anilist/callback` for AniList and
`http://127.0.0.1:4000/auth/mal/callback` for MyAnimeList.

Generate a local encryption key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Keep that key private and stable for any database containing encrypted provider tokens.

### Run the Atlas development stack

Start the Atlas API, sync worker, Vite, and Electron together:

```bash
npm run dev:atlas --prefix backend
```

The Vite development server runs at `http://127.0.0.1:5173` and uses the local Atlas API
at `http://127.0.0.1:3001`. Press Ctrl+C in the launcher terminal to stop the stack.

### Run the legacy SQLite stack

For legacy compatibility work, run the API and Vite in separate terminals. Start Electron in a
third terminal if you need the desktop shell.

```bash
npm start --prefix backend
npm run dev --prefix frontend
npm run desktop --prefix backend
```

The legacy API defaults to port 3000 and Vite defaults to port 5173.

### Validate changes

Frontend checks:

```bash
npm run lint --prefix frontend
npm run build --prefix frontend
```

Backend security smoke test:

```bash
npm run security:check --prefix backend
```

Full release-readiness pass:

```bash
npm run release:check --prefix backend
```

The full pass validates version alignment, packaging inputs, syntax, frontend lint and build,
fresh and legacy database migrations, authentication and encryption behavior, backup restoration,
security controls, and patch integrity. It does not replace hands-on release testing.

## Building packages

Prepare a release version from `backend/` by replacing `<version>` with the intended version:

```bash
npm run release:version -- "<version>"
```

This updates the backend package and lockfile together and creates the matching release-notes
scaffold. Complete those notes, commit the changes, and push or merge to `main`. GitHub Actions
then validates the release, builds the Windows and Linux packages in parallel, creates the version
tag and GitHub release, and uploads all generated assets. A version that already has a GitHub
release is not rebuilt.

For local packaging, from `backend/`:

```bash
npm run dist
```

builds the Windows release on Windows, while:

```bash
npm run dist:linux
```

builds Linux artifacts on Linux.

## Contributing

Before proposing a large change, [open an issue](https://github.com/DandelionEater/Seenary/issues) to discuss its fit, platform impact, data migration, and maintenance cost.
