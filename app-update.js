/* LIVY application updates; isolated from the private catalogue.
   Background checks remain silent unless a newer published version exists. */
(() => {
  'use strict';
  const CURRENT_VERSION = '6.8.0';
  const VERSION_URL = './version.json';
  const SERVICE_WORKER_URL = './sw.js';
  const banner = document.getElementById('livyUpdateBanner');
  const message = document.getElementById('livyUpdateMessage');
  const button = document.getElementById('livyUpdateButton');
  const dismiss = document.getElementById('livyUpdateDismiss');
  const versionLabel = document.getElementById('livyCurrentVersion');
  if (!banner || !message || !button || !dismiss) return;
  if (versionLabel) versionLabel.textContent = 'LIVY ' + CURRENT_VERSION;

  // The banner is exclusively an available-update notification, not a
  // persistent update centre or a place for "up to date"/offline messages.
  banner.hidden = true;
  let targetVersion = '';
  let dismissedVersion = '';
  let applying = false;
  let checking = false;
  let registration = null;

  const compare = (a, b) => {
    const x = String(a).split('.').map(v => parseInt(v, 10) || 0);
    const y = String(b).split('.').map(v => parseInt(v, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  };
  const setBanner = text => {
    if (!targetVersion) return;
    banner.hidden = false;
    message.textContent = text;
  };
  const isSafe = () => {
    // Existing application-scope bindings in index.html. Prevent reloads
    // during catalogue edits or Supabase synchronisation conflicts.
    try { return typeof dirty === 'undefined' || (!dirty && !busy && !conflict); }
    catch { return false; }
  };
  const checkForUpdates = async ({ manual = false } = {}) => {
    if (applying) return { status: 'installing', message: 'Installing LIVY update…' };
    if (checking) return { status: 'checking', message: 'Checking for updates…' };

    if (!('serviceWorker' in navigator) || location.protocol !== 'https:') {
      banner.hidden = true;
      return { status: 'unsupported', message: 'Update checks require the secure HTTPS application.' };
    }
    if (!navigator.onLine) {
      banner.hidden = true;
      return { status: 'offline', message: 'You are offline. Connect to the internet and try again.' };
    }
    checking = true;
    try {
      const response = await fetch(VERSION_URL + '?check=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!response.ok) throw Error('HTTP ' + response.status);
      const data = await response.json();
      const latest = String(data.version || '');
      if (!/^\d+\.\d+\.\d+$/.test(latest)) throw Error('Invalid version information');
      if (compare(latest, CURRENT_VERSION) > 0) {
        if (targetVersion !== latest) dismissedVersion = '';
        targetVersion = latest;
        window.LivySuite?.publish('update','update:'+latest,'LIVY update available','Version '+latest+' is ready to install.','update');
        if (manual || dismissedVersion !== latest) {
          button.hidden = false;
          button.disabled = false;
          button.textContent = 'Install update';
          setBanner('Update available · LIVY ' + latest + ' is ready to install.');
        }
        return { status: 'available', version: latest,
          message: 'LIVY ' + latest + ' is available. Select Install update in the notification.' };
      }
      // Installed version is current. Never turn the update notification
      // into an "up to date" banner.
      targetVersion = '';
      banner.hidden = true;
      return { status: 'up-to-date', version: CURRENT_VERSION,
        message: 'LIVY ' + CURRENT_VERSION + ' is up to date.' };
    } catch (error) {
      // Network/server errors are shown only where a manual check was made.
      // Do not interrupt login or catalogue operations.
      banner.hidden = true;
      console.info('LIVY update check unavailable', error.message);
      return { status: 'error', message: 'Unable to check for updates (' + error.message + '). Try again.' };
    } finally {
      checking = false;
    }
  };

  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (applying) location.reload();
  });

  const apply = async () => {
    if (applying || !targetVersion) return;
    if (!isSafe()) {
      setBanner('You have unsynced changes. Select Sync now and wait for "Synced" before updating.');
      return;
    }
    applying = true;
    button.disabled = true;
    button.textContent = 'Updating…';
    setBanner('Preparing LIVY ' + targetVersion + '…');
    try {
      registration = registration || await navigator.serviceWorker.getRegistration('./');
      if (!registration) registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
      await registration.update();
      let waiting = registration.waiting;
      // update() can resolve before the new worker finishes installing.
      if (!waiting && registration.installing) {
        const worker = registration.installing;
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => { worker.removeEventListener('statechange', onState); reject(Error('Update installation timed out')); }, 45000);
          function onState() {
            if (!['installed', 'activated', 'redundant'].includes(worker.state)) return;
            clearTimeout(timeout); worker.removeEventListener('statechange', onState);
            if (worker.state === 'redundant') reject(Error('Update worker could not install')); else resolve();
          }
          worker.addEventListener('statechange', onState); onState();
        });
        waiting = registration.waiting;
      }
      if (waiting) {
        waiting.postMessage({ type: 'LIVY_SKIP_WAITING' });
        // Allow retry instead of leaving an indefinite installing state.
        setTimeout(() => {
          if (!applying) return;
          applying = false; button.disabled = false; button.textContent = 'Retry update';
          setBanner('Update activation is taking longer than expected. Retry when online.');
        }, 45000);
        return; // controllerchange reloads after activation
      }
      if (navigator.serviceWorker.controller) {
        location.reload();
      } else {
        setBanner('Update prepared. Close and reopen LIVY to complete installation.');
        applying = false;
        button.disabled = false;
        button.textContent = 'Install update';
      }
    } catch (error) {
      setBanner('Update could not be installed. Check your connection and retry.');
      console.error('LIVY update failure', error);
      applying = false;
      button.disabled = false;
      button.textContent = 'Retry update';
    }
  };

  dismiss.addEventListener('click', () => {
    dismissedVersion = targetVersion;
    banner.hidden = true;
  });
  button.addEventListener('click', () => {
    if (targetVersion) apply();
  });

  // Manual update checks are available inside More → Updates / Operations → Updates.
  window.LivyUpdates = {
    check: () => checkForUpdates({ manual: true }),
    version: CURRENT_VERSION
  };
  window.addEventListener('focus', () => { void checkForUpdates(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdates();
  });
  window.addEventListener('online', () => { void checkForUpdates(); });
  void checkForUpdates();
  navigator.serviceWorker?.ready.then(r => { registration = r; }).catch(() => {});
  setInterval(() => { void checkForUpdates(); }, 60 * 60 * 1000);
})();
