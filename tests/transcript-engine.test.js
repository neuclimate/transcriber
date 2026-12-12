const test = require("node:test");
const assert = require("node:assert/strict");
const {
  isNoiseText,
  formatElapsed,
  mergeCaptionText,
  TranscriptStore,
  detectPlatformFromHost,
  getWhisperLanguageCode,
  selectSupportedAudioMimeType,
  getAudioFileExtension,
  formatMarkdownTranscript
} = require("../transcript-engine.js");

test("isNoiseText filters Meet system messages and trivial noise", () => {
  assert.equal(isNoiseText(""), true);
  assert.equal(isNoiseText("a"), true);
  assert.equal(isNoiseText("Captions are on"), true);
  assert.equal(isNoiseText("Vibha turned on captions"), true);
  assert.equal(isNoiseText("Live captions"), true);
  assert.equal(isNoiseText("Hello everyone, let's begin."), false);
});

test("formatElapsed formats milliseconds into MM:SS", () => {
  assert.equal(formatElapsed(0), "00:00");
  assert.equal(formatElapsed(65000), "01:05");
  assert.equal(formatElapsed(3661000), "61:01");
  assert.equal(formatElapsed(-500), "00:00");
});

test("mergeCaptionText handles normal growth and avoids losing words on flicker", () => {
  assert.equal(mergeCaptionText("Hello", "Hello world"), "Hello world");
  // Shorter flicker must not truncate already captured words
  assert.equal(mergeCaptionText("Hello world how are you", "Hello world"), "Hello world how are you");
});

test("mergeCaptionText seamlessly merges scrolled-off long utterances", () => {
  const prev = "We need to finalize the quarterly budget and review the hiring plan";
  const next = "and review the hiring plan before Friday afternoon with finance";
  const merged = mergeCaptionText(prev, next);
  assert.equal(
    merged,
    "We need to finalize the quarterly budget and review the hiring plan before Friday afternoon with finance"
  );
});

test("mergeCaptionText handles speech-to-text auto-correction", () => {
  const prev = "Let's schedule the meeting for Tuesday morning at ten";
  const next = "Let's schedule the meeting for Tuesday morning at 10:00 AM";
  assert.equal(mergeCaptionText(prev, next), next);
});

test("TranscriptStore handles simultaneous multi-speaker blocks without ping-pong duplication", () => {
  const store = new TranscriptStore();
  const blockA = { dom: "A" };
  const blockB = { dom: "B" };

  // Scan 1: Speaker A starts talking
  let r1 = store.upsertBlock(blockA, "Vibha", "Good morning", "10:00:01");
  assert.equal(r1.changed, true);
  assert.equal(r1.action, "insert");

  // Scan 2: Speaker B starts while Speaker A's block is still visible
  let r2a = store.upsertBlock(blockA, "Vibha", "Good morning", "10:00:01");
  let r2b = store.upsertBlock(blockB, "Anil", "Hi Vibha", "10:00:02");
  assert.equal(r2a.changed, false);
  assert.equal(r2b.changed, true);
  assert.equal(r2b.action, "insert");

  // Scan 3: Speaker B continues while Speaker A's block is still in DOM
  let r3a = store.upsertBlock(blockA, "Vibha", "Good morning", "10:00:01");
  let r3b = store.upsertBlock(blockB, "Anil", "Hi Vibha, ready to start?", "10:00:02");
  assert.equal(r3a.changed, false);
  assert.equal(r3b.changed, true);
  assert.equal(r3b.action, "update");

  assert.equal(store.entries.length, 2);
  assert.equal(store.entries[0].speaker, "Vibha");
  assert.equal(store.entries[0].text, "Good morning");
  assert.equal(store.entries[1].speaker, "Anil");
  assert.equal(store.entries[1].text, "Hi Vibha, ready to start?");
});

test("TranscriptStore enforces maxEntries cap", () => {
  const store = new TranscriptStore({ maxEntries: 3 });
  store.upsertBlock({ k: 1 }, "A", "First line", "10:00:01");
  store.upsertBlock({ k: 2 }, "B", "Second line", "10:00:02");
  store.upsertBlock({ k: 3 }, "A", "Third line", "10:00:03");
  store.upsertBlock({ k: 4 }, "B", "Fourth line", "10:00:04");

  assert.equal(store.entries.length, 3);
  assert.equal(store.entries[0].text, "Second line");
  assert.equal(store.entries[2].text, "Fourth line");
});

test("formatMarkdownTranscript produces clean Markdown with platform title", () => {
  const md = formatMarkdownTranscript(
    [{ time: "10:00:01", speaker: "Vibha", text: "Hello team" }],
    "2026-12-12",
    "Zoom"
  );
  assert.ok(md.includes("# Zoom Transcript"));
  assert.ok(md.includes("Date: 2026-12-12"));
  assert.ok(md.includes("- **[10:00:01] Vibha:** Hello team"));
});

test("detectPlatformFromHost identifies Meet, Zoom, Teams, WhatsApp, and generic calls", () => {
  assert.equal(detectPlatformFromHost("meet.google.com"), "Meet");
  assert.equal(detectPlatformFromHost("us05web.zoom.us"), "Zoom");
  assert.equal(detectPlatformFromHost("teams.microsoft.com"), "Teams");
  assert.equal(detectPlatformFromHost("teams.live.com"), "Teams");
  assert.equal(detectPlatformFromHost("web.whatsapp.com"), "WhatsApp");
  assert.equal(detectPlatformFromHost("example.com"), "Call");
});

test("getWhisperLanguageCode maps English, Hindi, and Bengali BCP-47 tags", () => {
  assert.equal(getWhisperLanguageCode("hi-IN"), "hindi");
  assert.equal(getWhisperLanguageCode("bn-IN"), "bengali");
  assert.equal(getWhisperLanguageCode("en-IN"), "english");
  assert.equal(getWhisperLanguageCode("en-US"), "english");
});

test("selectSupportedAudioMimeType and getAudioFileExtension handle Android/Desktop vs Apple iOS", () => {
  const chromeMime = selectSupportedAudioMimeType((m) => m.includes("webm"));
  assert.equal(chromeMime, "audio/webm;codecs=opus");
  assert.equal(getAudioFileExtension(chromeMime), "webm");

  const iosMime = selectSupportedAudioMimeType((m) => m === "audio/mp4");
  assert.equal(iosMime, "audio/mp4");
  assert.equal(getAudioFileExtension(iosMime), "m4a");
});

test("TranscriptStore handles 5000 rapid updates quickly", () => {
  const store = new TranscriptStore();
  const start = Date.now();
  const blocks = Array.from({ length: 50 }, (_, i) => ({ id: i }));
  for (let i = 0; i < 5000; i++) {
    const b = blocks[i % 50];
    store.upsertBlock(b, `Speaker ${i % 5}`, `Utterance number ${Math.floor(i / 50)} word ${i}`, "10:00:00");
  }
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 500, `Expected <500ms, got ${elapsed}ms`);
  assert.equal(store.entries.length, 50);
});
