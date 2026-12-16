// Runs only on AeroGap's own pages, so AeroGap can tell the extension is here
// and which id to send messages to.
document.documentElement.dataset.aerogapExtension = chrome.runtime.id;
