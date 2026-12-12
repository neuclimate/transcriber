chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;

  let streamId = "";
  try {
    if (tab.url && tab.url.startsWith("https://meet.google.com/")) {
      // Inject engine + content.js on demand so user doesn't have to refresh an active Meet call
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          files: ["transcript-engine.js", "content.js"]
        });
      } catch (injErr) {
        console.warn("content.js injection skipped:", injErr);
      }

      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    }
  } catch (err) {
    console.warn("tabCapture.getMediaStreamId failed:", err);
  }

  const url = chrome.runtime.getURL(
    `recorder.html?tabId=${encodeURIComponent(tab.id)}&streamId=${encodeURIComponent(streamId)}`
  );

  await chrome.windows.create({
    url,
    type: "popup",
    width: 460,
    height: 680
  });
});
