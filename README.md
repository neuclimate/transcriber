# Sevakshetra Universal Call & Offline Meeting Transcriber (v1.3.0)

A lightweight, 100% local **Chrome/Edge Extension** + **Offline Mobile/Desktop PWA** to record audio and transcribe meetings in **English, Hindi (हिन्दी), and Bengali (বাংলা)** across:
- **Browser Calls:** Google Meet, Zoom Web, Microsoft Teams Web, WhatsApp Web
- **Desktop Calls:** Zoom App, Teams App, WhatsApp Desktop (via System Audio)
- **Offline / In-Person / Phone Calls:** Android, iPhone/iPad (Apple iOS), and Desktop via the offline-first PWA

## 1. Install Desktop Browser Extension (Chrome / Edge)
1. Open `chrome://extensions` (or `edge://extensions`).
2. Turn **ON** **Developer mode**.
3. Click **Load unpacked** and select `tools/meet-recorder-extension`.

## 2. Install on Phone (Android & Apple iPhone/iPad) — Offline PWA
The `pwa/` app is an offline-first Progressive Web App (automatically deployable via GitHub Pages using `.github/workflows/pages.yml`):
- **Android (Chrome/Edge):** Open your GitHub Pages URL (`https://neuclimate.github.io/transcriber/`) and tap **Install App** / **Add to Home screen**.
- **Apple iPhone / iPad (Safari):** Open the URL in Safari, tap **Share** → **Add to Home Screen**.
- **Offline Use:** Once opened once, the app shell caches locally via Service Worker (`sw.js`). Audio recordings (`.webm` on Android/Desktop, `.m4a` on iPhone/iPad) and transcripts are saved in **IndexedDB** with zero internet required.
- **Offline AI Transcription (Hindi / Bengali / English):** Tap **Download Offline AI Model** once while online to cache the multilingual Whisper model locally, then transcribe saved offline recordings anytime without internet.

## Testing & Packaging
```bash
npm test   # Runs 12 unit tests (zero dependencies)
npm run check
```
Marketplace zip output: `dist/sevakshetra-call-recorder-v1.3.0.zip`.
