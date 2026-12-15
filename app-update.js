/* LIVY application updates — intentionally independent of the private catalogue. */
(() => {
  'use strict';
  const CURRENT_VERSION = '5.3.0';
  const VERSION_URL = './version.json';
  const SERVICE_WORKER_URL = './sw.js';
  const banner = document.getElementById('livyUpdateBanner');
  const message = document.getElementById('livyUpdateMessage');
  const button = document.getElementById('livyUpdateButton');
  const dismiss = document.getElementById('livyUpdateDismiss');
  const versionLabel = document.getElementById('livyCurrentVersion');
  if (!banner || !message || !button || !dismiss) return;
  if (versionLabel) versionLabel.textContent = 'LIVY ' + CURRENT_VERSION;
  // Display an accurate update centre each time LIVY opens.
  banner.hidden = false;
  button.hidden = false;
  button.textContent = 'Check now';
  message.textContent = 'LIVY ' + CURRENT_VERSION + ' · Checking for updates…';
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') {
    message.textContent = 'Update checking is available in the HTTPS app.';
    button.hidden = true;
    return;
  }

  let targetVersion = '';
  let applying = false;
  let registration = null;
  const compare = (a, b) => {
    const x = String(a).split('.').map(v => parseInt(v, 10) || 0);
    const y = String(b).split('.').map(v => parseInt(v, 10) || 0);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
    }
    return 0;
  };
  const show = (text) => {
    banner.hidden = false;
    message.textContent = text;
  };
  const isSafe = () => {
    // These are application-scope bindings, defined in index.html.
    // Do not reload with unsynced edits or while a sync is in progress.
    try { return typeof dirty === 'undefined' || (!dirty && !busy && !conflict); }
    catch { return false; }
  };
  const checkForUpdates = async () => {
    if (applying) return;
    if (!navigator.onLine) {
      show('LIVY ' + CURRENT_VERSION + ' · Offline. Update checks resume when connected.');
      button.textContent = 'Check now';
      return;
    }
    try {
      const response = await fetch(VERSION_URL + '?check=' + Date.now(), {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' }
      });
      if (!response.ok) return;
      const data = await response.json();
      const latest = String(data.version || '');
      if (!/^\d+\.\d+\.\d+$/.test(latest)) return;
      if (compare(latest, CURRENT_VERSION) > 0) {
        targetVersion = latest;
        show('Update available · LIVY ' + latest + ' is ready to install.');
        button.textContent = 'Install update';
      } else {
        targetVersion = '';
        show('LIVY ' + CURRENT_VERSION + ' installed · You are up to date with published software. See Operations → Feature status for planned features.');
        button.textContent = 'Check now';
      }
    } catch (error) {
      // Offline and transient checks are nonfatal; catalogue work continues.
      show('Unable to check updates. Tap Check now to retry.');
      button.textContent = 'Check now';
      console.info('LIVY update check unavailable', error.message);
    }
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (applying) location.reload();
  });

  const apply = async () => {
    if (applying) return;
    if (!isSafe()) {
      show('You have unsynced changes. Select Sync now and wait for "Synced" before updating.');
      return;
    }
    applying = true;
    button.disabled = true;
    button.textContent = 'Updating…';
    show('Preparing LIVY ' + (targetVersion || 'update') + '…');
    try {
      registration = registration || await navigator.serviceWorker.getRegistration('./');
      if (!registration) {
        registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL);
      }
      await registration.update();
      const waiting = registration.waiting;
      if (waiting) {
        waiting.postMessage({ type: 'LIVY_SKIP_WAITING' });
        return; // controllerchange reloads after activation
      }
      // The old v6 worker may have activated automatically. Refresh after the
      // explicit user action only; never update while edits are unsaved.
      if (navigator.serviceWorker.controller) {
        location.reload();
      } else {
        show('Update prepared. Close and reopen LIVY to complete installation.');
        applying = false;
        button.disabled = false;
        button.textContent = 'Install update';
      }
    } catch (error) {
      show('Update could not be installed. Check your connection and retry.');
      console.error('LIVY update failure', error);
      applying = false;
      button.disabled = false;
      button.textContent = 'Retry update';
    }
  };

  dismiss.addEventListener('click', () => { banner.hidden = true; });
  button.addEventListener('click', () => {
    if (targetVersion) apply();
    else checkForUpdates();
  });
  window.addEventListener('focus', checkForUpdates);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdates();
  });
  window.addEventListener('online', checkForUpdates);
  // Check on launch and hourly while the app is open.
  checkForUpdates();
  navigator.serviceWorker.ready.then(r => { registration = r; }).catch(() => {});
  setInterval(checkForUpdates, 60 * 60 * 1000);
})();
