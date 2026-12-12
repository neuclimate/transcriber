# Privacy Policy — Sevakshetra Meet Recorder & Transcriber

**Effective Date:** December 12, 2026

Sevakshetra Meet Recorder & Transcriber processes all meeting audio and live captions **100% locally** inside your browser.

## Data Collection & Storage
- **No Remote Servers:** We do not collect, transmit, sell, or share any audio, transcripts, or personal data with any external server or third party.
- **Local Storage Only:** Live captions are temporarily buffered in `chrome.storage.local` on your device so your transcript persists if the popup is closed, and are exported only when you click **Save .md**.
- **Audio Recordings:** Audio streams (Google Meet tab audio and your microphone) are mixed locally in memory using Web Audio API / `MediaRecorder` and saved directly to your Downloads folder as a `.webm` file when you stop recording.

## Permissions Used
- `tabCapture` & `activeTab`: Capture audio from the active Google Meet tab when you start recording.
- `scripting`: Attach the caption reader to an already-open Google Meet tab without requiring a page reload.
- `storage`: Temporarily store the active meeting transcript locally in your browser.
- `https://meet.google.com/*`: Read live captions displayed in Google Meet.
