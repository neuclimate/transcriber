const Engine = globalThis.SevakshetraTranscript;
const DB = globalThis.SevakshetraOfflineDB;

const netBadge = document.getElementById("netBadge");
const langSelect = document.getElementById("langSelect");
const speakerInput = document.getElementById("speakerInput");
const startRecBtn = document.getElementById("startRecBtn");
const stopRecBtn = document.getElementById("stopRecBtn");
const voiceBtn = document.getElementById("voiceBtn");
const recStatus = document.getElementById("recStatus");
const transcriptBox = document.getElementById("transcriptBox");
const clearTransBtn = document.getElementById("clearTransBtn");
const saveTransBtn = document.getElementById("saveTransBtn");
const noteForm = document.getElementById("noteForm");
const noteInput = document.getElementById("noteInput");
const preloadAiBtn = document.getElementById("preloadAiBtn");
const aiStatus = document.getElementById("aiStatus");
const meetingsList = document.getElementById("meetingsList");

const store = new Engine.TranscriptStore();
const rowElements = new Map();
let emptyPlaceholder = null;

let mediaRecorder = null;
let recordedChunks = [];
let activeStream = null;
let timerInterval = null;
let startTime = 0;

let recognition = null;
let voiceActive = false;
let voiceSeq = 1;
let currentVoiceKey = `voice_${voiceSeq}`;

let whisperWorker = null;
let activeAiMeetingId = null;

// Register Service Worker for 100% offline app shell
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

function updateNetworkBadge() {
  if (navigator.onLine) {
    netBadge.className = "badge badge-ok";
    netBadge.textContent = "Online • Offline Ready";
  } else {
    netBadge.className = "badge badge-warn";
    netBadge.textContent = "Offline Mode";
  }
}
window.addEventListener("online", updateNetworkBadge);
window.addEventListener("offline", updateNetworkBadge);
updateNetworkBadge();

function showEmptyState() {
  if (!emptyPlaceholder) {
    emptyPlaceholder = document.createElement("div");
    emptyPlaceholder.className = "t-empty";
    emptyPlaceholder.textContent =
      "Start Live Voice-to-Text, add notes, or record an offline meeting.";
  }
  transcriptBox.replaceChildren(emptyPlaceholder);
}

function formatLine(item) {
  return `[${item.time}] ${item.speaker}: ${item.text}`;
}

function renderAllEntries() {
  rowElements.clear();
  if (store.entries.length === 0) {
    showEmptyState();
    return;
  }
  const frag = document.createDocumentFragment();
  for (const item of store.entries) {
    const row = document.createElement("div");
    row.className = "t-line";
    row.textContent = formatLine(item);
    rowElements.set(item.id, row);
    frag.appendChild(row);
  }
  transcriptBox.replaceChildren(frag);
  transcriptBox.scrollTop = transcriptBox.scrollHeight;
}

function applyEntryDelta(entry) {
  if (!entry || !entry.id) return;
  const nearBottom =
    transcriptBox.scrollHeight - transcriptBox.scrollTop - transcriptBox.clientHeight < 60;
  if (emptyPlaceholder && emptyPlaceholder.parentNode === transcriptBox) {
    emptyPlaceholder.remove();
  }
  const existing = rowElements.get(entry.id);
  if (existing) {
    existing.textContent = formatLine(entry);
  } else {
    const row = document.createElement("div");
    row.className = "t-line";
    row.textContent = formatLine(entry);
    rowElements.set(entry.id, row);
    transcriptBox.appendChild(row);
  }
  if (nearBottom) {
    transcriptBox.scrollTop = transcriptBox.scrollHeight;
  }
  void DB.saveCurrentTranscript(store.toSerializable());
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// --- Offline Audio Recording (Android .webm + Apple iOS .m4a) ---
startRecBtn.addEventListener("click", async () => {
  try {
    recordedChunks = [];
    activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = Engine.selectSupportedAudioMimeType((m) =>
      MediaRecorder.isTypeSupported(m)
    );
    mediaRecorder = mimeType
      ? new MediaRecorder(activeStream, { mimeType })
      : new MediaRecorder(activeStream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      const actualMime = mediaRecorder.mimeType || mimeType || "audio/webm";
      const blob = new Blob(recordedChunks, { type: actualMime });
      recordedChunks = [];
      if (activeStream) {
        activeStream.getTracks().forEach((t) => t.stop());
        activeStream = null;
      }

      const meeting = {
        id: `mtg_${Date.now()}`,
        createdAt: Date.now(),
        title: `Offline Meeting ${new Date().toLocaleString()}`,
        language: langSelect.value,
        mimeType: actualMime,
        audioBlob: blob,
        transcript: store.toSerializable()
      };
      await DB.saveMeeting(meeting);
      await renderMeetingsList();

      startRecBtn.disabled = false;
      stopRecBtn.disabled = true;
      recStatus.textContent = "Status: Saved offline! Ready.";
    };

    mediaRecorder.start(5000);
    startTime = Date.now();
    startRecBtn.disabled = true;
    stopRecBtn.disabled = false;
    recStatus.textContent = "Status: Recording (00:00)";
    timerInterval = setInterval(() => {
      recStatus.textContent = `Status: Recording (${Engine.formatElapsed(
        Date.now() - startTime
      )})`;
    }, 1000);
  } catch (err) {
    recStatus.textContent = `Error: ${err.message}`;
  }
});

stopRecBtn.addEventListener("click", () => {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  stopRecBtn.disabled = true;
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    recStatus.textContent = "Status: Saving offline...";
    mediaRecorder.stop();
  }
});

// --- Multilingual Live Voice-to-Text (en-IN, en-US, hi-IN, bn-IN) ---
voiceBtn.addEventListener("click", () => {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    recStatus.textContent =
      "Live Voice-to-Text unsupported here; record audio & use Offline AI.";
    return;
  }

  if (voiceActive && recognition) {
    voiceActive = false;
    recognition.stop();
    voiceBtn.textContent = "Live Voice-to-Text";
    return;
  }

  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = langSelect.value || "en-IN";

  recognition.onresult = (event) => {
    const speaker = (speakerInput.value || "").trim() || "Speaker";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0] ? result[0].transcript : "";
      const res = store.upsertBlock(currentVoiceKey, speaker, text);
      if (res.changed && res.entry) {
        applyEntryDelta(res.entry);
      }
      if (result.isFinal) {
        voiceSeq += 1;
        currentVoiceKey = `voice_${voiceSeq}`;
      }
    }
  };

  recognition.onend = () => {
    if (voiceActive) {
      try {
        recognition.start();
      } catch (_) {}
    }
  };

  voiceActive = true;
  recognition.start();
  voiceBtn.textContent = "Stop Voice-to-Text";
});

noteForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = (noteInput.value || "").trim();
  if (!text) return;
  const speaker = (speakerInput.value || "").trim() || "Note";
  const res = store.upsertBlock(`note_${Date.now()}`, speaker, text);
  if (res.changed && res.entry) {
    applyEntryDelta(res.entry);
  }
  noteInput.value = "";
});

clearTransBtn.addEventListener("click", async () => {
  store.clear();
  await DB.saveCurrentTranscript([]);
  renderAllEntries();
});

saveTransBtn.addEventListener("click", () => {
  const md = Engine.formatMarkdownTranscript(store.toSerializable(), undefined, "Offline Meeting");
  const blob = new Blob([md], { type: "text/markdown" });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  triggerDownload(blob, `Sevakshetra_Offline_Transcript_${stamp}.md`);
});

// --- Offline Whisper AI Worker ---
function ensureWhisperWorker() {
  if (whisperWorker) return whisperWorker;
  whisperWorker = new Worker("./whisper-worker.js", { type: "module" });
  whisperWorker.onmessage = async (event) => {
    const msg = event.data || {};
    if (msg.type === "status") {
      aiStatus.textContent = msg.message;
    } else if (msg.type === "progress") {
      aiStatus.textContent = `Downloading offline model: ${msg.progress}%`;
    } else if (msg.type === "ready") {
      aiStatus.textContent = "Offline AI model cached & ready (works without internet).";
    } else if (msg.type === "error") {
      aiStatus.textContent = `AI Error: ${msg.message}`;
      activeAiMeetingId = null;
    } else if (msg.type === "result" && msg.result) {
      const chunks = Array.isArray(msg.result.chunks) ? msg.result.chunks : [];
      const speaker = (speakerInput.value || "").trim() || "Speaker";
      if (chunks.length > 0) {
        for (let i = 0; i < chunks.length; i++) {
          const c = chunks[i];
          const res = store.upsertBlock(`ai_${Date.now()}_${i}`, speaker, c.text || "");
          if (res.changed && res.entry) applyEntryDelta(res.entry);
        }
      } else if (msg.result.text) {
        const res = store.upsertBlock(`ai_${Date.now()}`, speaker, msg.result.text);
        if (res.changed && res.entry) applyEntryDelta(res.entry);
      }
      aiStatus.textContent = "Offline AI transcription complete!";
      activeAiMeetingId = null;
    }
  };
  return whisperWorker;
}

preloadAiBtn.addEventListener("click", () => {
  const worker = ensureWhisperWorker();
  worker.postMessage({ type: "preload", modelId: "Xenova/whisper-small" });
});

async function decodeAudioToFloat32(blob) {
  const arrayBuf = await blob.arrayBuffer();
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const decoded = await ctx.decodeAudioData(arrayBuf);
    return decoded.getChannelData(0);
  } finally {
    await ctx.close().catch(() => {});
  }
}

async function renderMeetingsList() {
  const items = await DB.listMeetings();
  if (items.length === 0) {
    meetingsList.textContent = "No saved offline meetings yet.";
    return;
  }
  const frag = document.createDocumentFragment();
  for (const m of items) {
    const wrap = document.createElement("div");
    wrap.className = "meeting-item";

    const title = document.createElement("div");
    title.style.fontWeight = "600";
    title.style.fontSize = "13px";
    title.textContent = `${m.title} (${m.language || "en-IN"})`;

    const actions = document.createElement("div");
    actions.className = "row";
    actions.style.marginTop = "6px";

    const dlBtn = document.createElement("button");
    dlBtn.className = "btn-secondary";
    dlBtn.textContent = "Save Audio";
    dlBtn.onclick = () => {
      const ext = Engine.getAudioFileExtension(m.mimeType);
      triggerDownload(m.audioBlob, `${m.id}.${ext}`);
    };

    const aiBtn = document.createElement("button");
    aiBtn.className = "btn-accent";
    aiBtn.textContent = "Transcribe Offline (AI)";
    aiBtn.onclick = async () => {
      if (activeAiMeetingId) return;
      activeAiMeetingId = m.id;
      aiStatus.textContent = "Decoding offline audio...";
      try {
        const audioData = await decodeAudioToFloat32(m.audioBlob);
        const worker = ensureWhisperWorker();
        const whisperLang = Engine.getWhisperLanguageCode(langSelect.value || m.language);
        worker.postMessage(
          { type: "transcribe", modelId: "Xenova/whisper-small", audioData, language: whisperLang },
          [audioData.buffer]
        );
      } catch (err) {
        aiStatus.textContent = `Audio decode error: ${err.message}`;
        activeAiMeetingId = null;
      }
    };

    const delBtn = document.createElement("button");
    delBtn.className = "btn-danger";
    delBtn.textContent = "Delete";
    delBtn.onclick = async () => {
      await DB.deleteMeeting(m.id);
      await renderMeetingsList();
    };

    actions.append(dlBtn, aiBtn, delBtn);
    wrap.append(title, actions);
    frag.appendChild(wrap);
  }
  meetingsList.replaceChildren(frag);
}

async function init() {
  const saved = await DB.loadCurrentTranscript();
  if (saved.length > 0) {
    store.load(saved);
  }
  renderAllEntries();
  await renderMeetingsList();
}

void init();
