const select = document.getElementById('app');
const { app = 'online' } = await chrome.storage.local.get('app');
select.value = app;
select.addEventListener('change', async () => {
  await chrome.storage.local.set({ app: select.value });
  document.getElementById('saved').textContent = 'Saved. Close and reopen the side window.';
});
