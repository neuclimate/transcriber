((root) => {
  const DEFAULT_MAX_ENTRIES = 10000;

  function normalizeWhitespace(str) {
    return String(str || "").replace(/\s+/g, " ").trim();
  }

  function isNoiseText(text) {
    const clean = normalizeWhitespace(text);
    if (clean.length < 2) return true;
    const lower = clean.toLowerCase();
    return (
      lower === "captions are on" ||
      lower === "captions are off" ||
      lower === "live captions" ||
      lower.includes("turned on captions") ||
      lower.includes("turned off captions") ||
      lower.includes("captions are turned on") ||
      lower.includes("captions are turned off")
    );
  }

  function formatTimeHHMMSS(date = new Date()) {
    return date.toTimeString().slice(0, 8);
  }

  function formatElapsed(ms) {
    const safeMs = Math.max(0, Number(ms) || 0);
    const sec = Math.floor(safeMs / 1000);
    const m = String(Math.floor(sec / 60)).padStart(2, "0");
    const s = String(sec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  /**
   * Merge an updated caption string into an existing entry without losing
   * scrolled-off leading words or duplicating overlapping suffixes/prefixes.
   */
  function mergeCaptionText(prevText, nextText) {
    const prev = normalizeWhitespace(prevText);
    const next = normalizeWhitespace(nextText);

    if (!next) return prev;
    if (!prev) return next;
    if (prev === next) return prev;

    // Normal growth: new words appended
    if (next.startsWith(prev)) return next;

    // Temporary flicker to a shorter prefix: keep the longer previous text
    if (prev.startsWith(next)) return prev;

    // Google Meet scrolled off the beginning of a long utterance:
    // find the longest word-aligned overlap between suffix of prev and prefix of next
    const prevWords = prev.split(" ");
    const nextWords = next.split(" ");
    const maxOverlap = Math.min(prevWords.length, nextWords.length);

    for (let overlap = maxOverlap; overlap >= 2; overlap--) {
      let match = true;
      for (let i = 0; i < overlap; i++) {
        if (prevWords[prevWords.length - overlap + i] !== nextWords[i]) {
          match = false;
          break;
        }
      }
      if (match) {
        return prevWords.concat(nextWords.slice(overlap)).join(" ");
      }
    }

    // Speech-to-text auto-correction near the end while keeping the same start
    const minLen = Math.min(prev.length, next.length);
    let commonPrefix = 0;
    while (commonPrefix < minLen && prev[commonPrefix] === next[commonPrefix]) {
      commonPrefix++;
    }
    if (commonPrefix >= 12 || (minLen > 0 && commonPrefix / minLen >= 0.6)) {
      return next;
    }

    // Fallback: if next is a distinct continuation, keep next
    return next;
  }

  class TranscriptStore {
    constructor(options = {}) {
      this.maxEntries = options.maxEntries || DEFAULT_MAX_ENTRIES;
      this.entries = [];
      this.byId = new Map();
      this.blockToId = new WeakMap();
      this.keyToId = new Map();
      this.nextSeq = 1;
    }

    load(savedEntries) {
      this.entries = [];
      this.byId.clear();
      this.keyToId.clear();
      this.blockToId = new WeakMap();

      if (!Array.isArray(savedEntries)) return;

      for (const item of savedEntries) {
        if (!item || !item.text) continue;
        const text = normalizeWhitespace(item.text);
        if (isNoiseText(text)) continue;
        const id = item.id || `e_${this.nextSeq++}`;
        const entry = {
          id,
          time: item.time || formatTimeHHMMSS(),
          speaker: normalizeWhitespace(item.speaker) || "Speaker",
          text
        };
        this.entries.push(entry);
        this.byId.set(id, entry);
      }

      if (this.entries.length > this.maxEntries) {
        const overflow = this.entries.length - this.maxEntries;
        const removed = this.entries.splice(0, overflow);
        for (const r of removed) this.byId.delete(r.id);
      }
    }

    clear() {
      this.entries = [];
      this.byId.clear();
      this.keyToId.clear();
      this.blockToId = new WeakMap();
    }

    _getMappedId(blockKey) {
      if (blockKey && typeof blockKey === "object") {
        return this.blockToId.get(blockKey) || null;
      }
      if (blockKey !== undefined && blockKey !== null) {
        return this.keyToId.get(String(blockKey)) || null;
      }
      return null;
    }

    _setMappedId(blockKey, id) {
      if (blockKey && typeof blockKey === "object") {
        this.blockToId.set(blockKey, id);
      } else if (blockKey !== undefined && blockKey !== null) {
        this.keyToId.set(String(blockKey), id);
      }
    }

    /**
     * Upsert a caption block. `blockKey` may be a DOM Element (WeakMap-tracked)
     * or a string/number identifier.
     */
    upsertBlock(blockKey, rawSpeaker, rawText, timeStr) {
      const text = normalizeWhitespace(rawText);
      if (!text || isNoiseText(text)) {
        return { changed: false, action: "noop", entry: null };
      }

      const speaker = normalizeWhitespace(rawSpeaker) || "Speaker";
      const existingId = this._getMappedId(blockKey);

      if (existingId && this.byId.has(existingId)) {
        const entry = this.byId.get(existingId);
        const mergedText = mergeCaptionText(entry.text, text);
        const nextSpeaker =
          entry.speaker === "Speaker" && speaker !== "Speaker" ? speaker : entry.speaker;

        if (mergedText === entry.text && nextSpeaker === entry.speaker) {
          return { changed: false, action: "noop", entry };
        }

        entry.text = mergedText;
        entry.speaker = nextSpeaker;
        return { changed: true, action: "update", entry: { ...entry } };
      }

      // Check if Meet recreated the DOM node for the most recent entry of the same speaker
      const last = this.entries[this.entries.length - 1];
      if (last && last.speaker === speaker) {
        if (last.text === text) {
          this._setMappedId(blockKey, last.id);
          return { changed: false, action: "noop", entry: last };
        }
        const merged = mergeCaptionText(last.text, text);
        if (
          text.startsWith(last.text.slice(0, Math.min(18, last.text.length))) ||
          merged.length < last.text.length + text.length
        ) {
          // Only merge into `last` when there is real prefix/overlap continuity
          const hasOverlap =
            last.text.startsWith(text) ||
            text.startsWith(last.text) ||
            merged !== text;
          if (hasOverlap) {
            this._setMappedId(blockKey, last.id);
            if (merged === last.text) {
              return { changed: false, action: "noop", entry: last };
            }
            last.text = merged;
            return { changed: true, action: "update", entry: { ...last } };
          }
        }
      }

      const id = `e_${Date.now()}_${this.nextSeq++}`;
      const entry = {
        id,
        time: timeStr || formatTimeHHMMSS(),
        speaker,
        text
      };

      this.entries.push(entry);
      this.byId.set(id, entry);
      this._setMappedId(blockKey, id);

      if (this.entries.length > this.maxEntries) {
        const removed = this.entries.shift();
        if (removed) this.byId.delete(removed.id);
      }

      return { changed: true, action: "insert", entry: { ...entry } };
    }

    toSerializable() {
      return this.entries.map((e) => ({
        id: e.id,
        time: e.time,
        speaker: e.speaker,
        text: e.text
      }));
    }
  }

  const SUPPORTED_LANGUAGES = [
    { code: "en-IN", label: "English (India)", whisper: "english" },
    { code: "en-US", label: "English (US)", whisper: "english" },
    { code: "hi-IN", label: "हिन्दी (Hindi)", whisper: "hindi" },
    { code: "bn-IN", label: "বাংলা (Bengali)", whisper: "bengali" }
  ];

  function getWhisperLanguageCode(bcp47) {
    const code = String(bcp47 || "").toLowerCase();
    if (code.startsWith("hi")) return "hindi";
    if (code.startsWith("bn")) return "bengali";
    return "english";
  }

  function selectSupportedAudioMimeType(isSupportedFn) {
    const check = typeof isSupportedFn === "function" ? isSupportedFn : () => false;
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4"
    ];
    for (const mime of candidates) {
      try {
        if (check(mime)) return mime;
      } catch (_) {}
    }
    return "";
  }

  function getAudioFileExtension(mimeType) {
    const m = String(mimeType || "").toLowerCase();
    if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "m4a";
    return "webm";
  }

  function detectPlatformFromHost(hostname) {
    const h = String(hostname || "").toLowerCase();
    if (h.includes("meet.google.com")) return "Meet";
    if (h.includes("zoom.us")) return "Zoom";
    if (h.includes("teams.microsoft.com") || h.includes("teams.live.com")) return "Teams";
    if (h.includes("web.whatsapp.com")) return "WhatsApp";
    return "Call";
  }

  function formatMarkdownTranscript(
    entries,
    dateStr = new Date().toLocaleString(),
    platform = "Call"
  ) {
    const title = platform && platform !== "Call" ? `${platform} Transcript` : "Call Transcript";
    const header = `# ${title}\nDate: ${dateStr}\n\n---\n\n`;
    const list = Array.isArray(entries) ? entries : [];
    const body = list
      .map((item) => `- **[${item.time}] ${item.speaker}:** ${item.text}`)
      .join("\n");
    return header + body;
  }

  const api = {
    DEFAULT_MAX_ENTRIES,
    SUPPORTED_LANGUAGES,
    normalizeWhitespace,
    isNoiseText,
    formatTimeHHMMSS,
    formatElapsed,
    mergeCaptionText,
    TranscriptStore,
    detectPlatformFromHost,
    getWhisperLanguageCode,
    selectSupportedAudioMimeType,
    getAudioFileExtension,
    formatMarkdownTranscript
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.SevakshetraTranscript = api;
})(typeof globalThis !== "undefined" ? globalThis : window);
