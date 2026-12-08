// Service worker: forwards toolbar icon clicks and keyboard shortcuts to the YouTube tab.

function send(tabId, type) {
  if (tabId == null) return;
  // If the tab isn't YouTube (or was opened before the extension was installed) there's no receiver: ignore.
  chrome.tabs.sendMessage(tabId, { type }).catch(() => {});
}

chrome.action.onClicked.addListener((tab) => send(tab.id, 'toggle-panel'));

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) send(tab.id, command);
});
