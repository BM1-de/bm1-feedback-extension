// Runs on the BM1 Issue server only. After "Erlauben" on /connect?what=extension the page puts the token on
// <html data-issue-token data-issue-name> and fires 'bm1-issue-token'; this script hands it to background.js,
// which stores it and closes the tab.
(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  document.documentElement.dataset.issueExtension = api.runtime.getManifest().version;
  let sent = false;
  const take = () => {
    const d = document.documentElement.dataset;
    if (sent || !d.issueToken) return;
    sent = true;
    api.runtime.sendMessage({ type: 'bm1-issue:token', token: d.issueToken, name: d.issueName ?? '' }).catch(() => {});
    delete d.issueToken;
  };
  // The page's inline script may have run before this content script (document_end), or fire later.
  take();
  window.addEventListener('bm1-issue-token', take);
})();
