# Sevakshetra Universal Call Recorder & Transcriber (v1.2.0)

A lightweight, 100% local Chrome/Edge Manifest V3 extension to record audio (remote callers + your mic) and capture live transcripts into Markdown for **Google Meet, Zoom, Microsoft Teams, WhatsApp Web, and desktop/phone calls**.

## Install Locally (Developer Mode)
1. Open Chrome (or Edge) and go to `chrome://extensions`
2. Turn **ON** **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   `d:\Sevakshetra Personal Assistant\tools\meet-recorder-extension`

## How to Use on Any Call
1. **Browser Calls (Meet, Zoom Web, Teams Web, WhatsApp Web, etc.):**
   - Click the extension icon while on the call tab, keep **Browser Tab + Mic** selected, and click **Start Audio Recording**.
   - On Meet / Teams / Zoom Web, turn **ON Captions** for automatic speaker-attributed transcription.
2. **Desktop App Calls (Zoom App, Teams App, WhatsApp Desktop):**
   - Click the extension icon, select **Desktop App / System Audio + Mic**, click **Start Audio Recording**, and choose **Entire Screen** + **Share system audio**.
   - Click **Start Voice-to-Text (Mic)** for live transcription.
3. **In-Person / Phone on Speaker:**
   - Select **Microphone Only** and click **Start Audio Recording** + **Start Voice-to-Text (Mic)**.
4. When the call ends:
   - Click **Stop & Save Audio** → downloads `Sevakshetra_<Platform>_....webm`
   - Click **Save .md** → downloads `Sevakshetra_<Platform>_Transcript_....md`

## Testing
Run the unit test suite (requires Node.js 18+, zero external dependencies):
```bash
npm test
```

## Building for Chrome Web Store / Edge Add-ons Marketplace
Package only the extension runtime files into `dist/sevakshetra-call-recorder-v1.2.0.zip` (excluding `tests/`, `dist/`, and dev files), then upload the `.zip` to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) or [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview).
