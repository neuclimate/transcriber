// Web Worker for non-blocking on-device Whisper transcription (English, Hindi, Bengali)
let transcriber = null;
let loadedModelId = "";

async function loadPipeline(modelId) {
  if (transcriber && loadedModelId === modelId) return transcriber;

  self.postMessage({ type: "status", message: `Loading offline AI model (${modelId})...` });
  const { pipeline, env } = await import(
    "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0"
  );
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  transcriber = await pipeline("automatic-speech-recognition", modelId, {
    dtype: "q8",
    progress_callback: (prog) => {
      if (prog && prog.status === "progress" && typeof prog.progress === "number") {
        self.postMessage({
          type: "progress",
          progress: Math.round(prog.progress),
          file: prog.file || ""
        });
      }
    }
  });
  loadedModelId = modelId;
  self.postMessage({ type: "ready", modelId });
  return transcriber;
}

self.onmessage = async (event) => {
  const { type, modelId, audioData, language } = event.data || {};
  try {
    if (type === "preload") {
      await loadPipeline(modelId || "Xenova/whisper-small");
      return;
    }

    if (type === "transcribe") {
      const pipe = await loadPipeline(modelId || "Xenova/whisper-small");
      self.postMessage({ type: "status", message: `Transcribing (${language || "english"}) offline...` });
      const result = await pipe(audioData, {
        language: language || "english",
        task: "transcribe",
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true
      });
      self.postMessage({ type: "result", result });
    }
  } catch (err) {
    self.postMessage({ type: "error", message: (err && err.message) || String(err) });
  }
};
