<div align="center">
  <img src="icons/1024x1024.png" alt="Seenary icon" width="128" />

  # Seenary

  **Track the anime you watch, the manga you read, and what you want to discover next.**

  [Website](https://seenary.app) ·
  <a href="https://www.seenary.app/#download"><img src="https://api.iconify.design/lucide/download.svg?color=%2358a6ff" width="16" height="16" alt="" /> Download Seenary</a> ·
  [Report an issue](https://github.com/DandelionEater/Seenary/issues)

  <a href="https://www.seenary.app/api/download/windows"><img src="https://api.iconify.design/logos/microsoft-windows.svg" width="16" height="16" alt="" /> Windows installer</a> ·
  <a href="https://www.seenary.app/api/download/linux/appimage"><img src="https://api.iconify.design/logos/linux-tux.svg" width="16" height="16" alt="" /> Linux AppImage</a> ·
  <a href="https://www.seenary.app/api/download/linux/flatpak"><img src="https://api.iconify.design/logos/linux-tux.svg" width="16" height="16" alt="" /> Linux Flatpak</a> ·
  <a href="https://www.seenary.app/api/download/linux/tarball"><img src="https://api.iconify.design/logos/linux-tux.svg" width="16" height="16" alt="" /> Linux tarball</a>

  [![Latest GitHub release](https://img.shields.io/github/v/release/DandelionEater/Seenary?include_prereleases&label=release)](https://github.com/DandelionEater/Seenary/releases)
</div>

> [!NOTE]
> Seenary is currently in beta. Back up important library data and report anything that does
> not behave as expected.

## What is Seenary?

Seenary is a free anime and manga tracker for Windows and Linux. Keep both libraries in one
place, find recommendations based on what you enjoy, and see what’s coming up on the release
calendar. A desktop overlay, system tray, and shortcuts keep your library close at hand.

Your Seenary account saves your library in the cloud. If you lose your connection, the app keeps
a local copy and uploads queued edits when you reconnect. Optional provider sync lets you link
either AniList or MyAnimeList and choose when to send changes back.

## Highlights

- **Anime and manga libraries** — track episode, chapter, and volume progress alongside scores,
  notes, dates, favorites, rewatches, and rereads.
- **Personalized discovery** — explore trending titles and recommendations shaped by your library.
  Rearrange shelves and customize layouts, filters, and display density.
- **Release calendar and desktop reminders** — browse upcoming anime and manga releases and
  get reminders for titles you are watching, reading, or planning.
- **Broader search** — find titles, characters, studios, theme songs, and artists, or search
  for anime and manga by genre or tag.
- **Rich details** — related titles, suggested watch order, characters, staff, studios, tags,
  streaming links, trailers, artwork inspection, and opening or ending music previews.
- **AniList and MyAnimeList integration** — import public lists, link one provider at a time,
  pull anime and manga updates, and send library changes manually or automatically.
- **Flexible imports and backups** — import AniList, MyAnimeList, text, or PDF lists and move
  versioned backups between Windows and Linux.
- **Desktop integration** — use a frameless overlay, tray controls, remembered window sizes,
  launch at login, and configurable shortcuts.

## Release notes

The [0.2.7-beta release notes](release-notes-0.2.7-beta.md) cover faster desktop startup,
refreshed loading screens, account shortcuts, profile pictures, and fixes for repeat counts.
Published versions and their notes are available on [GitHub Releases](https://github.com/DandelionEater/Seenary/releases).

## Data and connected services

Seenary uses:

- [AniList](https://anilist.co) for anime and manga metadata, characters, staff, studios,
  relations, discovery, and optional account synchronization.
- [MyAnimeList](https://myanimelist.net) for metadata, optional list imports, and account synchronization.
- [AnimeThemes](https://animethemes.moe) for opening and ending metadata, artist credits, and
  available audio previews.

Provider accounts are optional. Exported Seenary backups do not include login sessions, OAuth
tokens, service credentials, or disposable caches. OAuth tokens stored by the hosted service are
encrypted at rest.

See [Seenary privacy information](PRIVACY.md) for details on optional usage statistics.

## Feedback and contributions

Seenary Applications maintains the Seenary ecosystem. Contributor recruitment is currently closed.
Bug reports and feature suggestions are welcome through [GitHub Issues](https://github.com/DandelionEater/Seenary/issues).
For architecture, local setup, testing, and packaging, see the [development guide](Dev.md).
