// Blink service worker: injects the beam, publishes the page details to the encrypted relay.
importScripts('relay.js');
const BAD = /^(chrome|edge|about|chrome-extension|devtools|view-source):/;

async function toggle(tab, want) {
  if (!tab || !tab.id) return { ok: false, reason: 'No tab to beam.' };
  if (tab.url && BAD.test(tab.url)) return { ok: false, reason: 'Chrome pages can’t be beamed. Open a normal website.' };
  const { amp = 0.035 } = await chrome.storage.local.get('amp');
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['codec.js', 'beam.js'] });
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: (want, amp) => window.__blink.toggle(want, amp), args: [want ?? null, amp] });
    return { ok: true, on: r.result };
  } catch (e) { return { ok: false, reason: 'Chrome blocked this page. Try another tab.' }; }
}

// Alt+B: the tab object comes with the command, and the command itself grants activeTab
// one signing key per beam, kept in session storage so it survives the service worker being put to sleep
async function signerFor(code) {
  const k = 'sg:' + code, got = (await chrome.storage.session.get(k))[k];
  if (got) return BlinkRelay.importSigner(got);
  const sg = await BlinkRelay.newSigner(); await chrome.storage.session.set({ [k]: await BlinkRelay.exportSigner(sg) }); return sg;
}

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'toggle-beam') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const r = await toggle(tab);
  if (!r.ok) { chrome.action.setBadgeBackgroundColor({ color: '#F2F2F2' }); chrome.action.setBadgeText({ text: '!' }); setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500); }
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    if (msg.type === 'publish') { // from beam.js in a page
      try { await BlinkRelay.publish(msg.code, msg.data, null, 4000, await signerFor(msg.code)); reply({ ok: true }); } catch (e) { reply({ ok: false, reason: String(e && e.message || e) }); }
      return;
    }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (msg.type === 'toggle') reply(await toggle(tab, msg.want));
    else if (msg.type === 'state') {
      const cmds = await chrome.commands.getAll(); const key = (cmds.find(c => c.name === 'toggle-beam') || {}).shortcut || '';
      if (!tab || (tab.url && BAD.test(tab.url))) return reply({ ok: false, key, reason: 'Open a normal website to beam it.' });
      try { const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => window.__blink ? window.__blink.state() : { on: false, info: null } }); reply({ ok: true, key, ...r.result, url: tab.url, title: tab.title }); }
      catch (e) { reply({ ok: true, key, on: false, url: tab.url, title: tab.title }); }
    } else if (msg.type === 'amp') { await chrome.storage.local.set({ amp: msg.amp }); try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: a => window.__blink && window.__blink.setAmp(a), args: [msg.amp] }); } catch (e) { } reply({ ok: true }); }
    else if (msg.type === 'shortcuts') { chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); reply({ ok: true }); }
  })();
  return true;
});

// ---- self-update: G:\blink is kept fresh by a scheduled `git pull` (tools/setup-autoupdate.cmd).
// An unpacked extension serves its files straight from disk, so we compare them with what was
// loaded and reload ourselves when they change (never in the middle of a beam).
const FILES = ['manifest.json', 'background.js', 'beam.js', 'codec.js', 'relay.js', 'popup.html', 'popup.js'];
async function snapshot() {
  const parts = await Promise.all(FILES.map(f => fetch(chrome.runtime.getURL(f), { cache: 'no-store' }).then(r => r.ok ? r.text() : '').catch(() => '')));
  return parts.join('\u0000');
}
async function remember() { await chrome.storage.local.set({ loadedSnap: await snapshot() }); }
async function anyBeaming() {
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    if (!t.id || !t.url || BAD.test(t.url)) continue;
    try { const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => !!(window.__blink && window.__blink.state().on) }); if (r && r.result) return true; } catch (e) { }
  }
  return false;
}
chrome.runtime.onInstalled.addListener(remember);  // fires on load and on every reload
chrome.runtime.onStartup.addListener(remember);    // Chrome start loads the files fresh from disk
chrome.alarms.create('selfupdate', { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async a => {
  if (a.name !== 'selfupdate') return;
  const { loadedSnap } = await chrome.storage.local.get('loadedSnap');
  const now = await snapshot();
  if (!loadedSnap) return chrome.storage.local.set({ loadedSnap: now });
  if (now !== loadedSnap && !(await anyBeaming())) chrome.runtime.reload();
});
