# Seenary 0.2.7 Beta

Tag: `v0.2.7-beta`

Seenary 0.2.7-beta focuses on getting you to Home faster and fixing a few lingering bugs, including repeat counts for rewatches and rereads. This update also refreshes the desktop and title-page loading screens and makes account settings easier to use.

## New

- **Account shortcuts in Settings.** See your recovery email, password status, and linked provider at a glance. Each pill jumps to the matching sign-in setting.
- **Profile pictures.** Add a photo with drag and drop, then zoom and reposition it before saving. Your saved photo also appears in the account menu. Reuse up to five recent pictures, clear a crop or remove a preset, and re-crop newly uploaded photos from the editable copy on your device.

## Improvements

- **Faster startup.** In Windows development testing, time to reach Home dropped from **11.57 seconds** to a median of **3.32 seconds**.
- **Better fit on phones.** Sign-in, Settings, the list entry editor, and the privacy prompt work better on narrow screens. Both privacy choices stay visible while the prompt scrolls.
- The list entry calendar centers on its date field and opens above or below it to stay clear of the editor buttons. Click outside it or press Escape to close it.

## Design changes

- **New desktop loading screen.** Seenary shows its logo and a loading indicator while the app starts.
- **Anime and manga loading previews.** Title pages show placeholders for the cover, stats, and other details while the entry loads.
- Official links now use the **X** name and a refreshed Instagram icon.

## Reliability and fixes

- Completing an anime rewatch or manga reread now updates its repeat count. Anime rewatches also keep the original watch dates and record rewatch dates separately.
- If Seenary cannot save your analytics choice, the prompt dismisses and sharing stays off for that session. You can try again in Settings.
- The browser app redirects its `www` alias to `web.seenary.app` and asks search engines to leave the app out of their index. The public homepage remains `seenary.app`.
- Closing Seenary in Atlas development mode now waits for the local API, sync worker, and Vite to exit.
