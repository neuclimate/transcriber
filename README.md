# Sevakshetra Meet Recorder & Transcriber (v1.1.0)

A lightweight, 100% local Chrome/Edge Manifest V3 extension to record Google Meet audio (both remote speaker + your mic) and capture live speaker-attributed captions into a Markdown transcript.

## Install Locally (Developer Mode)
1. Open Chrome (or Edge) and go to `chrome://extensions`
2. Turn **ON** **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder:
   `d:\Sevakshetra Personal Assistant\tools\meet-recorder-extension`

## How to Use on Your Call
1. Join your **Google Meet** call.
2. Press **`C`** inside Google Meet to turn **ON Captions** (this enables automatic speaker-attributed transcription).
3. Click the **Sevakshetra Meet Recorder** extension icon in your browser toolbar—a small floating window will open.
4. Click **Start Audio Recording** (keep the small window open during the call).
5. When the call ends:
   - Click **Stop & Save Audio** → downloads `Sevakshetra_Meet_....webm`
   - Click **Save .md** → downloads `Sevakshetra_Transcript_....md`

## Testing
Run the unit test suite (requires Node.js 18+, zero external dependencies):
```bash
npm test
```

## Building for Chrome Web Store / Edge Add-ons Marketplace
Package only the extension runtime files into `dist/sevakshetra-meet-recorder-v1.1.0.zip` (excluding `tests/`, `dist/`, and dev files), then upload the `.zip` to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) or [Microsoft Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview).
