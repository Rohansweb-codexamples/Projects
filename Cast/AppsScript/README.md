# Cast Apps Script backend

This folder contains the Google Apps Script backend for Cast. It replaces the Supabase realtime transport for shared Cast state and events. It does not alter the old Render server files or the existing Supabase project.

## Install

1. Open https://script.google.com and create a new project named **Cast Backend**.
2. Replace the contents of `Code.gs` with the contents of this folder's `Code.gs`.
3. Run `setupCastDatabase` once and approve the Google permissions. This creates a **Cast Live Database** spreadsheet in the script owner's Google Drive.
4. Deploy → New deployment → Web app.
5. Set **Execute as: Me** and **Who has access: Anyone**.
6. Deploy and copy the Web app URL ending in `/exec`.

The URL is needed to connect the Vercel pages. Do not share an Apps Script editor URL; use the deployed `/exec` URL.

## API

- GET `?action=health&callback=...` — JSONP health check.
- GET `?action=state&callback=...` — shared display state.
- GET `?action=poll&since=0&limit=100&callback=...` — new events.
- POST JSON text body `{"action":"event","eventName":"...","payload":{},"senderId":"...","senderRole":"..."}`.
- POST JSON text body `{"action":"state","state":{...}}`.

Reads use JSONP so the static Vercel site can read across domains. Writes are designed for a browser `fetch` using `mode:"no-cors"` and `Content-Type:"text/plain;charset=utf-8"`; the browser cannot inspect the POST response, so the client confirms delivery by seeing its event in the next poll.

The Events sheet is the event log. Shared display settings are stored in Apps Script properties. Keep the deployment access set to **Anyone** or the TV/controller pages will not be able to communicate.
