function detectPlatform(url) {
  if (!url) return "Call";
  const lower = url.toLowerCase();
  if (lower.includes("meet.google.com")) return "Meet";
  if (lower.includes("zoom.us")) return "Zoom";
  if (lower.includes("teams.microsoft.com") || lower.includes("teams.live.com")) return "Teams";
  if (lower.includes("web.whatsapp.com")) return "WhatsApp";
  return "Call";
}

function supportsDomCaptions(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return (
    lower.includes("meet.google.com") ||
    lower.includes("zoom.us") ||
    lower.includes("teams.microsoft.com") ||
    lower.includes("teams.live.com")
  );
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;

  const tabUrl = tab.url || "";
  const platform = detectPlatform(tabUrl);
  let streamId = "";

  try {
    if (tabUrl.startsWith("http://") || tabUrl.startsWith("https://")) {
      if (supportsDomCaptions(tabUrl)) {
        // Inject engine + content.js on demand so user doesn't have to refresh an active call
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["transcript-engine.js", "content.js"]
          });
        } catch (injErr) {
          console.warn("content.js injection skipped:", injErr);
        }
      }

      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    }
  } catch (err) {
    console.warn("tabCapture.getMediaStreamId failed:", err);
  }

  const url = chrome.runtime.getURL(
    `recorder.html?tabId=${encodeURIComponent(tab.id)}&streamId=${encodeURIComponent(streamId)}&platform=${encodeURIComponent(platform)}`
  );

  await chrome.windows.create({
    url,
    type: "popup",
    width: 470,
    height: 720
  });
});
