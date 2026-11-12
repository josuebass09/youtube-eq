// Service worker: reenvía el click en el ícono y los atajos de teclado a la pestaña de YouTube.

function send(tabId, type) {
  if (tabId == null) return;
  // Si la pestaña no es YouTube (o se abrió antes de instalar la extensión) no hay receptor: se ignora.
  chrome.tabs.sendMessage(tabId, { type }).catch(() => {});
}

chrome.action.onClicked.addListener((tab) => send(tab.id, 'toggle-panel'));

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) send(tab.id, command);
});
