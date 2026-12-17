/* LIVY application updates; isolated from the private catalogue.
   Background checks remain silent unless a newer published version exists. */
(() => {
  'use strict';
  const CURRENT_VERSION = '6.10.1';
  const VERSION_URL = './version.json';
  const SERVICE_WORKER_URL = './sw.js';
  const banner = document.getElementById('livyUpdateBanner');
  const message = document.getElementById('livyUpdateMessage');
  const button = document.getElementById('livyUpdateButton');
  const dismiss = document.getElementById('livyUpdateDismiss');
  const versionLabel = document.getElementById('livyCurrentVersion');
  if (!banner || !message || !button || !dismiss) return;
  if (versionLabel) versionLabel.textContent = 'LIVY ' + CURRENT_VERSION;
  const installedLabel=document.getElementById('livyInstalledVersion');
  const shellVersion=document.querySelector('meta[name="livy-release"]')?.content||'';
  const installKey='livy-update-attempt';
  let workerVersion='';
  function askWorker(worker){return new Promise(resolve=>{if(!worker)return resolve('');const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();resolve('');},1500);ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();resolve(String(e.data?.version||''));};try{worker.postMessage({type:'LIVY_GET_VERSION'},[ch.port2]);}catch{clearTimeout(timer);resolve('');}});}
  async function showInstalled(){workerVersion=await askWorker(navigator.serviceWorker?.controller);const matched=shellVersion===CURRENT_VERSION&&workerVersion===CURRENT_VERSION;const label='LIVY '+CURRENT_VERSION+(matched?' · Installed':' · '+(workerVersion&&workerVersion!==CURRENT_VERSION?'Restart required':'Checking cache'));if(installedLabel)installedLabel.textContent=label;if(matched){try{sessionStorage.removeItem(installKey);}catch{}}return matched;}
  void showInstalled();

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
    try { return typeof canReloadWorkspace==='function'?canReloadWorkspace():typeof dirty==='undefined'||(!dirty&&!busy&&!conflict); }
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
      const confirmed=await showInstalled();
      if (compare(latest, CURRENT_VERSION) > 0 || (!confirmed && latest===CURRENT_VERSION)) {
        if (targetVersion !== latest) dismissedVersion = '';
        targetVersion = latest;
        window.LivySuite?.publish('update','update:'+latest,'LIVY update available','Version '+latest+' is ready to install.','update');
        if (manual || dismissedVersion !== latest) {
          button.hidden = false;
          button.disabled = false;
          button.textContent = latest===CURRENT_VERSION?'Repair installation':'Install update';
          let attempted='';try{attempted=sessionStorage.getItem(installKey)||'';}catch{}
          setBanner(attempted===latest?'LIVY '+latest+' is published but this device has not confirmed installation. Retry update.':'Update available · LIVY '+latest+' is ready to install.');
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
    if (applying) {location.reload();return;}
    void showInstalled();
  });

  const apply = async () => {
    if (applying || !targetVersion) return;
    if (!isSafe()) {
      setBanner('Finish active edits or recording, then retry. Saved offline work does not prevent an update.');
      return;
    }
    applying = true;
    button.disabled = true;
    button.textContent = 'Updating…';
    setBanner('Preparing LIVY ' + targetVersion + '…');
    try {
      try{sessionStorage.setItem(installKey,targetVersion);}catch{}
      registration = await navigator.serviceWorker.getRegistration('./');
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
        const waitingVersion=await askWorker(waiting);
        if(waitingVersion&&compare(waitingVersion,targetVersion)<0)throw Error('The waiting worker is an older release. Retry after the latest files are available.');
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
        const actual=await askWorker(navigator.serviceWorker.controller);
        if(actual===targetVersion){location.reload();return;}
        throw Error('The new worker is not installed yet. Close other LIVY windows and retry.');
      } else {
        setBanner('Update prepared. Close and reopen LIVY to complete installation.');
        applying = false;
        button.disabled = false;
        button.textContent = 'Install update';
      }
    } catch (error) {
      setBanner('Update not confirmed · '+error.message+' Your workspace has been retained.');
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
    version: CURRENT_VERSION,
    installed: showInstalled
  };
  window.addEventListener('focus', () => { void checkForUpdates(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdates();
  });
  window.addEventListener('online', () => { void checkForUpdates(); });
  void checkForUpdates();
  navigator.serviceWorker?.ready.then(r => { registration = r; void showInstalled(); }).catch(() => {});
  setInterval(() => { void checkForUpdates(); }, 60 * 60 * 1000);
})();
