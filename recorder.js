const params = new URLSearchParams(window.location.search);
const streamId = params.get("streamId") || "";
const targetTabId = Number(params.get("tabId")) || 0;
const platform = params.get("platform") || "Call";

const Engine = globalThis.SevakshetraTranscript;

const platformSub = document.getElementById("platformSub");
const sourceMode = document.getElementById("sourceMode");
const startRecBtn = document.getElementById("startRecBtn");
const stopRecBtn = document.getElementById("stopRecBtn");
const recStatus = document.getElementById("recStatus");
const transcriptBox = document.getElementById("transcriptBox");
const captionBadge = document.getElementById("captionBadge");
const voiceTransBtn = document.getElementById("voiceTransBtn");
const langSelect = document.getElementById("langSelect");
const speakerInput = document.getElementById("speakerInput");
const clearTransBtn = document.getElementById("clearTransBtn");
const saveTransBtn = document.getElementById("saveTransBtn");

if (platformSub && platform !== "Call") {
  platformSub.textContent = `Connected to ${platform} — keep this window open during your call.`;
}
if (!streamId && sourceMode) {
  sourceMode.value = "system";
}

let mediaRecorder = null;
let recordedChunks = [];
let timerInterval = null;
let startTime = 0;
let activeStreams = [];
let audioCtx = null;

// Incremental transcript state: O(1) DOM updates per caption delta
const rowElements = new Map();
const entriesById = new Map();
const entryOrder = [];
let emptyPlaceholder = null;

// Local SpeechRecognition fallback (for WhatsApp, Desktop Zoom/Teams, phone calls)
const localStore = new Engine.TranscriptStore();
let recognition = null;
let voiceActive = false;
let voiceUtteranceSeq = 1;
let currentVoiceKey = `voice_${voiceUtteranceSeq}`;
let voiceStorageTimer = null;

function stopAllStreams() {
  activeStreams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  activeStreams = [];
  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
  }
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Defer revocation so Chromium never aborts large .webm downloads
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

window.addEventListener("beforeunload", (e) => {
  if (mediaRecorder && mediaRecorder.state === "recording") {
    e.preventDefault();
    e.returnValue = "";
  }
});

startRecBtn.addEventListener("click", async () => {
  try {
    recordedChunks = [];
    audioCtx = new AudioContext({ latencyHint: "playback" });
    const dest = audioCtx.createMediaStreamDestination();
    const mode = sourceMode ? sourceMode.value : "tab";

    if (mode !== "mic") {
      let remoteStream = null;
      let usedTabCapture = false;

      if (mode === "tab" && streamId) {
        try {
          remoteStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              mandatory: {
                chromeMediaSource: "tab",
                chromeMediaSourceId: streamId
              }
            },
            video: false
          });
          usedTabCapture = true;
        } catch (tabErr) {
          console.warn("tabCapture failed, falling back to screen/tab picker:", tabErr);
        }
      }

      if (!remoteStream) {
        recStatus.textContent =
          mode === "system"
            ? "Select 'Entire Screen' & check 'Share system audio'..."
            : "Select your call tab/screen & check 'Share audio'...";
        remoteStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true
        });
        // Only need audio; stop video track immediately
        remoteStream.getVideoTracks().forEach((t) => t.stop());
      }
      activeStreams.push(remoteStream);

      if (remoteStream.getAudioTracks().length > 0) {
        const remoteSource = audioCtx.createMediaStreamSource(remoteStream);
        remoteSource.connect(dest);
        // tabCapture mutes the tab, so route audio back to speakers; getDisplayMedia does not mute
        if (usedTabCapture) {
          remoteSource.connect(audioCtx.destination);
        }
      }
    }

    // Capture user's microphone
    try {
      const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeStreams.push(micStream);
      const micSource = audioCtx.createMediaStreamSource(micStream);
      micSource.connect(dest);
    } catch (micErr) {
      if (mode === "mic") {
        throw new Error("Microphone permission is required for Microphone Only mode.");
      }
      console.warn("Mic capture skipped or denied:", micErr);
    }

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "audio/webm";

    mediaRecorder = new MediaRecorder(dest.stream, { mimeType });
    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    mediaRecorder.onstop = () => {
      const blob = new Blob(recordedChunks, { type: mimeType });
      recordedChunks = [];
      const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      triggerDownload(blob, `Sevakshetra_${platform}_${stamp}.webm`);
      stopAllStreams();
      startRecBtn.disabled = false;
      stopRecBtn.disabled = true;
      recStatus.textContent = "Status: Saved! Ready for next recording.";
    };

    // 5-second timeslice reduces GC & IPC overhead during long meetings
    mediaRecorder.start(5000);
    startTime = Date.now();
    startRecBtn.disabled = true;
    stopRecBtn.disabled = false;
    recStatus.textContent = "Status: Recording (00:00)";
    timerInterval = setInterval(() => {
      recStatus.textContent = `Status: Recording (${Engine.formatElapsed(Date.now() - startTime)})`;
    }, 1000);
  } catch (err) {
    recStatus.textContent = `Error: ${err.message}`;
    stopAllStreams();
    startRecBtn.disabled = false;
    stopRecBtn.disabled = true;
  }
});

stopRecBtn.addEventListener("click", () => {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  stopRecBtn.disabled = true;
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    recStatus.textContent = "Status: Finalizing & saving audio...";
    mediaRecorder.stop();
  } else {
    startRecBtn.disabled = false;
    recStatus.textContent = "Status: Ready (00:00)";
  }
});

function showEmptyState() {
  if (!emptyPlaceholder) {
    emptyPlaceholder = document.createElement("div");
    emptyPlaceholder.className = "t-empty";
    emptyPlaceholder.textContent =
      "Waiting for captions or Voice-to-Text...";
  }
  transcriptBox.replaceChildren(emptyPlaceholder);
}

function formatLineText(item) {
  return `[${item.time}] ${item.speaker}: ${item.text}`;
}

function applyTranscriptDeltas(deltas) {
  if (!Array.isArray(deltas) || deltas.length === 0) return;

  const isNearBottom =
    transcriptBox.scrollHeight - transcriptBox.scrollTop - transcriptBox.clientHeight < 60;

  if (emptyPlaceholder && emptyPlaceholder.parentNode === transcriptBox) {
    emptyPlaceholder.remove();
  }

  let frag = null;
  for (const item of deltas) {
    if (!item || !item.id) continue;
    const existingRow = rowElements.get(item.id);
    if (existingRow) {
      existingRow.textContent = formatLineText(item);
      entriesById.set(item.id, item);
    } else {
      const row = document.createElement("div");
      row.className = "t-line";
      row.textContent = formatLineText(item);
      rowElements.set(item.id, row);
      entriesById.set(item.id, item);
      entryOrder.push(item.id);
      if (!frag) frag = document.createDocumentFragment();
      frag.appendChild(row);
    }
  }

  if (frag) {
    transcriptBox.appendChild(frag);
  }
  if (isNearBottom) {
    transcriptBox.scrollTop = transcriptBox.scrollHeight;
  }
}

function renderFullTranscript(list) {
  rowElements.clear();
  entriesById.clear();
  entryOrder.length = 0;

  if (!Array.isArray(list) || list.length === 0) {
    showEmptyState();
    return;
  }

  const frag = document.createDocumentFragment();
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    const id = item.id || `loaded_${i}`;
    const normalized = { ...item, id };
    const row = document.createElement("div");
    row.className = "t-line";
    row.textContent = formatLineText(normalized);
    rowElements.set(id, row);
    entriesById.set(id, normalized);
    entryOrder.push(id);
    frag.appendChild(row);
  }
  transcriptBox.replaceChildren(frag);
  transcriptBox.scrollTop = transcriptBox.scrollHeight;
}

function scheduleVoiceStorageFlush() {
  if (voiceStorageTimer) return;
  voiceStorageTimer = setTimeout(async () => {
    voiceStorageTimer = null;
    const ordered = entryOrder.map((id) => entriesById.get(id)).filter(Boolean);
    await chrome.storage.local.set({ meetTranscript: ordered }).catch(() => {});
  }, 2000);
}

function toggleVoiceTranscription() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    captionBadge.className = "badge badge-warn";
    captionBadge.textContent = "Voice-to-Text not supported in this browser";
    return;
  }

  if (voiceActive && recognition) {
    voiceActive = false;
    recognition.stop();
    voiceTransBtn.textContent = "Start Voice-to-Text (Mic)";
    return;
  }

  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = (langSelect && langSelect.value) || "en-IN";

  recognition.onresult = (event) => {
    const speaker = (speakerInput && speakerInput.value.trim()) || "Speaker";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0] ? result[0].transcript : "";
      const res = localStore.upsertBlock(currentVoiceKey, speaker, text);
      if (res.changed && res.entry) {
        applyTranscriptDeltas([res.entry]);
        scheduleVoiceStorageFlush();
      }
      if (result.isFinal) {
        voiceUtteranceSeq += 1;
        currentVoiceKey = `voice_${voiceUtteranceSeq}`;
      }
    }
  };

  recognition.onerror = (event) => {
    if (event.error === "not-allowed") {
      voiceActive = false;
      voiceTransBtn.textContent = "Start Voice-to-Text (Mic)";
      captionBadge.className = "badge badge-warn";
      captionBadge.textContent = "Mic permission denied for Voice-to-Text";
    }
  };

  recognition.onend = () => {
    if (voiceActive) {
      // Auto-restart continuous speech recognition if user hasn't stopped it
      try {
        recognition.start();
      } catch (_) {}
    }
  };

  voiceActive = true;
  recognition.start();
  voiceTransBtn.textContent = "Stop Voice-to-Text (Mic)";
  captionBadge.className = "badge badge-ok";
  captionBadge.textContent = "Voice-to-Text (Mic): Active";
}

if (voiceTransBtn) {
  voiceTransBtn.addEventListener("click", toggleVoiceTranscription);
}

async function loadInitialTranscript() {
  if (targetTabId) {
    try {
      const res = await chrome.tabs.sendMessage(targetTabId, { type: "GET_TRANSCRIPT" });
      if (res && res.ok && Array.isArray(res.entries)) {
        renderFullTranscript(res.entries);
        return;
      }
    } catch (_) {
      // Tab may not have DOM caption script active; fall back to storage
    }
  }

  const data = await chrome.storage.local.get(["meetTranscript"]);
  const list = Array.isArray(data.meetTranscript) ? data.meetTranscript : [];
  renderFullTranscript(list);
}

async function checkCaptionStatus() {
  if (voiceActive) return;
  if (!targetTabId) {
    captionBadge.className = "badge badge-warn";
    captionBadge.textContent = "Use Voice-to-Text (Mic) or open from a call tab";
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(targetTabId, { type: "PING_MEET" });
    if (res && res.ok && res.captionsVisible) {
      captionBadge.className = "badge badge-ok";
      captionBadge.textContent = `${platform} Captions: Active`;
    } else {
      captionBadge.className = "badge badge-warn";
      captionBadge.textContent = `${platform} Captions: Off (turn on captions or use Voice-to-Text)`;
    }
  } catch (_) {
    captionBadge.className = "badge badge-warn";
    captionBadge.textContent = `${platform}: Use Voice-to-Text (Mic) for live captions`;
  }
}

clearTransBtn.addEventListener("click", async () => {
  localStore.clear();
  await chrome.storage.local.set({ meetTranscript: [] });
  if (targetTabId) {
    try {
      await chrome.tabs.sendMessage(targetTabId, { type: "CLEAR_TRANSCRIPT" });
    } catch (_) {}
  }
  renderFullTranscript([]);
});

saveTransBtn.addEventListener("click", async () => {
  let list = entryOrder.map((id) => entriesById.get(id)).filter(Boolean);
  if (list.length === 0) {
    const data = await chrome.storage.local.get(["meetTranscript"]);
    list = Array.isArray(data.meetTranscript) ? data.meetTranscript : [];
  }
  const md = Engine.formatMarkdownTranscript(list, undefined, platform);
  const blob = new Blob([md], { type: "text/markdown" });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  triggerDownload(blob, `Sevakshetra_${platform}_Transcript_${stamp}.md`);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === "TRANSCRIPT_DELTAS" && Array.isArray(msg.deltas)) {
    applyTranscriptDeltas(msg.deltas);
    captionBadge.className = "badge badge-ok";
    captionBadge.textContent = `${platform} Captions: Active`;
  }
});

void loadInitialTranscript();
void checkCaptionStatus();
setInterval(checkCaptionStatus, 5000);
