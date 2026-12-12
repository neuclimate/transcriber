(() => {
  if (typeof window.__sevakshetraCleanup === "function") {
    try {
      window.__sevakshetraCleanup();
    } catch (_) {}
  }

  const Engine = globalThis.SevakshetraTranscript;
  if (!Engine) {
    console.warn("SevakshetraTranscript engine not loaded.");
    return;
  }

  const SCAN_THROTTLE_MS = 150;
  const BODY_PROBE_THROTTLE_MS = 500;
  const STORAGE_FLUSH_MS = 2000;
  const HEALTH_CHECK_MS = 2000;

  const store = new Engine.TranscriptStore();
  const pendingDeltas = new Map();

  let captionContainer = null;
  let observer = null;
  let observerTarget = null;
  let healthInterval = null;

  let scanTimer = null;
  let lastScanAt = 0;

  let deltaTimer = null;
  let storageTimer = null;
  let dirty = false;
  let storageWriteInFlight = false;
  let disposed = false;

  const platform = Engine.detectPlatformFromHost(window.location.hostname);

  const PLATFORM_ADAPTERS = {
    Meet: {
      containers: [
        'div[role="region"][aria-label*="Caption" i]',
        'div[role="region"][aria-label*="Subtitle" i]',
        '.a4cQT',
        '.iOzk7',
        '[jsname="dsyhDe"]',
        'div[aria-live="polite"]'
      ],
      block: '.nMcdL, .TBMuR, [jscontroller="D1tHje"], [jscontroller="yE8h2b"]',
      speaker: '.NWpY1d, .zs7s8d, .KcIKyf, img[alt]',
      text: '.ygicle, .VbkSUe, .iTTPOb, [jsname="tgaKEf"]'
    },
    Teams: {
      containers: [
        '[data-tid="closed-captions-renderer"]',
        '[data-tid="closed-caption-v2-wrapper"]',
        'div[role="region"][aria-label*="Caption" i]',
        '.ts-captions-container',
        'div[aria-live="polite"]'
      ],
      block: '[data-tid="closed-caption-item"], [data-tid="closed-caption-v2-item"], .ts-caption-item',
      speaker: '[data-tid="closed-caption-author"], [data-tid="author"], .ts-caption-author',
      text: '[data-tid="closed-caption-text"], [data-tid="message-body"], .ts-caption-text'
    },
    Zoom: {
      containers: [
        '.live-transcription-subtitle__box',
        '#live-transcription-subtitle',
        '[aria-label*="Live Transcript" i]',
        '[aria-label*="Closed Caption" i]',
        '.closed-caption-container',
        'div[aria-live="polite"]'
      ],
      block: '.live-transcription-subtitle__item, .transcript-item, .zm-transcript-item',
      speaker: '.live-transcription-subtitle__speaker, .transcript-speaker, .speaker-name',
      text: '.live-transcription-subtitle__text, .transcript-text, .caption-text'
    }
  };

  const adapter = PLATFORM_ADAPTERS[platform] || PLATFORM_ADAPTERS.Meet;
  const CAPTION_SELECTORS = adapter.containers;
  const BLOCK_SELECTOR = adapter.block;
  const SPEAKER_SELECTOR = adapter.speaker;
  const TEXT_SELECTOR = adapter.text;

  function isExtensionContextValid() {
    try {
      return !!(chrome && chrome.runtime && chrome.runtime.id);
    } catch (_) {
      return false;
    }
  }

  function handleContextInvalidated(err) {
    const msg = String((err && err.message) || err || "");
    if (msg.includes("Extension context invalidated") || !isExtensionContextValid()) {
      if (typeof window.__sevakshetraCleanup === "function") {
        window.__sevakshetraCleanup();
      }
      return true;
    }
    return false;
  }

  function findCaptionContainer() {
    for (const sel of CAPTION_SELECTORS) {
      const el = document.querySelector(sel);
      if (el && el.isConnected) {
        const text = (el.textContent || "").trim();
        if (text.length > 0) {
          return el;
        }
      }
    }
    return null;
  }

  function extractBlocks(container) {
    const blocks = container.querySelectorAll(BLOCK_SELECTOR);
    const results = [];

    if (blocks.length > 0) {
      for (const block of blocks) {
        const speakerEl = block.querySelector(SPEAKER_SELECTOR);
        const textEl = block.querySelector(TEXT_SELECTOR);
        let speaker = "";
        if (speakerEl) {
          speaker = (speakerEl.textContent || speakerEl.getAttribute("alt") || "").trim();
        }
        const text = textEl ? (textEl.textContent || "").trim() : "";
        if (text && !Engine.isNoiseText(text)) {
          results.push({ key: block, speaker: speaker || "Speaker", text });
        }
      }
    }

    if (results.length === 0) {
      const raw = (container.textContent || "").trim();
      if (raw && !Engine.isNoiseText(raw)) {
        const lines = raw.split("\n").map((l) => l.trim()).filter(Boolean);
        if (lines.length >= 2) {
          const text = lines.slice(1).join(" ");
          if (!Engine.isNoiseText(text)) {
            results.push({ key: container, speaker: lines[0], text });
          }
        } else if (lines.length === 1 && !Engine.isNoiseText(lines[0])) {
          results.push({ key: container, speaker: "Speaker", text: lines[0] });
        }
      }
    }

    return results;
  }

  function flushDeltas() {
    if (deltaTimer) {
      clearTimeout(deltaTimer);
      deltaTimer = null;
    }
    if (disposed || pendingDeltas.size === 0 || !isExtensionContextValid()) return;

    const deltas = Array.from(pendingDeltas.values());
    pendingDeltas.clear();

    try {
      chrome.runtime.sendMessage({ type: "TRANSCRIPT_DELTAS", deltas }, () => {
        // Ignore "Receiving end does not exist" when recorder popup is closed
        void chrome.runtime.lastError;
      });
    } catch (err) {
      handleContextInvalidated(err);
    }
  }

  function scheduleDeltaFlush() {
    if (deltaTimer || disposed) return;
    deltaTimer = setTimeout(flushDeltas, SCAN_THROTTLE_MS);
  }

  async function flushStorage() {
    if (storageTimer) {
      clearTimeout(storageTimer);
      storageTimer = null;
    }
    if (disposed || !dirty || storageWriteInFlight || !isExtensionContextValid()) return;

    storageWriteInFlight = true;
    dirty = false;
    try {
      await chrome.storage.local.set({ meetTranscript: store.toSerializable() });
    } catch (err) {
      dirty = true;
      handleContextInvalidated(err);
    } finally {
      storageWriteInFlight = false;
      if (dirty && !disposed) {
        scheduleStorageFlush();
      }
    }
  }

  function scheduleStorageFlush() {
    if (storageTimer || disposed) return;
    storageTimer = setTimeout(() => {
      void flushStorage();
    }, STORAGE_FLUSH_MS);
  }

  function scanCaptions() {
    if (disposed) return;

    if (!captionContainer || !captionContainer.isConnected) {
      captionContainer = findCaptionContainer();
      if (captionContainer && observerTarget !== captionContainer) {
        attachObserverToContainer(captionContainer);
      }
    }

    if (!captionContainer) return;

    const blocks = extractBlocks(captionContainer);
    let anyChanged = false;

    for (const block of blocks) {
      const res = store.upsertBlock(block.key, block.speaker, block.text);
      if (res.changed && res.entry) {
        pendingDeltas.set(res.entry.id, res.entry);
        anyChanged = true;
      }
    }

    if (anyChanged) {
      dirty = true;
      scheduleDeltaFlush();
      scheduleStorageFlush();
    }
  }

  function scheduleScan() {
    if (disposed) return;
    const now = Date.now();
    const waitMs = observerTarget === captionContainer ? SCAN_THROTTLE_MS : BODY_PROBE_THROTTLE_MS;
    const remaining = waitMs - (now - lastScanAt);

    if (remaining <= 0) {
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      lastScanAt = now;
      scanCaptions();
    } else if (!scanTimer) {
      scanTimer = setTimeout(() => {
        scanTimer = null;
        lastScanAt = Date.now();
        scanCaptions();
      }, remaining);
    }
  }

  function attachObserverToContainer(container) {
    if (disposed || !container || !container.isConnected) return;
    if (observer) observer.disconnect();

    observerTarget = container;
    observer = new MutationObserver(scheduleScan);
    observer.observe(container, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function attachObserverToBody() {
    if (disposed || !document.body) return;
    if (observer) observer.disconnect();

    observerTarget = document.body;
    observer = new MutationObserver(() => {
      if (!captionContainer || !captionContainer.isConnected) {
        scheduleScan();
      }
    });
    // Observe only childList on document.body (no characterData) until caption container appears
    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function checkObserverHealth() {
    if (disposed) return;
    if (captionContainer && !captionContainer.isConnected) {
      captionContainer = null;
      attachObserverToBody();
    }
    if (!captionContainer) {
      const found = findCaptionContainer();
      if (found) {
        captionContainer = found;
        attachObserverToContainer(found);
        scanCaptions();
      }
    }
  }

  function onVisibilityOrHide() {
    if (document.visibilityState === "hidden") {
      flushDeltas();
      void flushStorage();
    }
  }

  function onMessage(msg, _sender, sendResponse) {
    if (!msg || !msg.type) return;

    if (msg.type === "PING_MEET") {
      const captionsVisible = !!findCaptionContainer();
      sendResponse({ ok: true, captionsVisible, count: store.entries.length });
      return;
    }

    if (msg.type === "GET_TRANSCRIPT") {
      sendResponse({ ok: true, entries: store.toSerializable() });
      return;
    }

    if (msg.type === "CLEAR_TRANSCRIPT") {
      store.clear();
      pendingDeltas.clear();
      dirty = false;
      if (storageTimer) {
        clearTimeout(storageTimer);
        storageTimer = null;
      }
      sendResponse({ ok: true });
    }
  }

  async function init() {
    if (!isExtensionContextValid()) return;

    try {
      const data = await chrome.storage.local.get(["meetTranscript"]);
      if (disposed) return;
      if (Array.isArray(data.meetTranscript) && data.meetTranscript.length > 0) {
        store.load(data.meetTranscript);
      }
    } catch (err) {
      if (handleContextInvalidated(err)) return;
    }

    chrome.runtime.onMessage.addListener(onMessage);
    document.addEventListener("visibilitychange", onVisibilityOrHide);
    window.addEventListener("pagehide", onVisibilityOrHide);

    captionContainer = findCaptionContainer();
    if (captionContainer) {
      attachObserverToContainer(captionContainer);
      scanCaptions();
    } else {
      attachObserverToBody();
    }

    healthInterval = setInterval(checkObserverHealth, HEALTH_CHECK_MS);
  }

  window.__sevakshetraCleanup = () => {
    disposed = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    observerTarget = null;
    if (scanTimer) {
      clearTimeout(scanTimer);
      scanTimer = null;
    }
    if (deltaTimer) {
      clearTimeout(deltaTimer);
      deltaTimer = null;
    }
    if (storageTimer) {
      clearTimeout(storageTimer);
      storageTimer = null;
    }
    if (healthInterval) {
      clearInterval(healthInterval);
      healthInterval = null;
    }
    document.removeEventListener("visibilitychange", onVisibilityOrHide);
    window.removeEventListener("pagehide", onVisibilityOrHide);
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch (_) {}
  };

  void init();
})();
