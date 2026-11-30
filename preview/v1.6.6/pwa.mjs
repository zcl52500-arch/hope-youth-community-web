const offline = document.querySelector('#offline');
const install = document.querySelector('#install');
const update = document.querySelector('#update');
const updateButton = document.querySelector('#apply-update');

function connection() { offline.hidden = navigator.onLine; }
window.addEventListener('online', connection);
window.addEventListener('offline', connection);
connection();

let prompt;
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  prompt = event;
  install.hidden = false;
});
install.addEventListener('click', async () => {
  if (!prompt) return;
  const current = prompt;
  prompt = undefined;
  install.hidden = true;
  try { await current.prompt(); } catch { /* Browser menu remains available. */ }
});
window.addEventListener('appinstalled', () => { install.hidden = true; });

if ('serviceWorker' in navigator) {
  const workers = navigator.serviceWorker;
  let requestedUpdate = false;
  workers.addEventListener('controllerchange', () => {
    if (requestedUpdate) location.reload();
  });
  workers.register(new URL('./sw.js', import.meta.url), {scope: new URL('./', import.meta.url).pathname}).then(registration => {
    function ready() { update.hidden = !registration.waiting || !workers.controller; }
    ready();
    registration.addEventListener('updatefound', () => {
      registration.installing?.addEventListener('statechange', ready);
    });
    updateButton.addEventListener('click', () => {
      requestedUpdate = true;
      registration.waiting?.postMessage('ACTIVATE_UPDATE');
    });
  }).catch(() => {
    const status = document.querySelector('#message');
    status.textContent = '离线功能暂不可用，在线演示仍可使用。';
    status.hidden = false;
  });
}
