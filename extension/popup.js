const $ = id => document.getElementById(id);
const names = { '0.025': 'Max', '0.035': 'Balanced', '0.05': 'Fast' };
let on = false;
function render(s) {
  on = !!s.on;
  const yt = /youtube\.com\/(watch|shorts|live)|youtu\.be\//.test(s.url || '');
  $('kind').textContent = yt ? 'YouTube · same second' : 'Website';
  $('head').textContent = on ? 'Beaming. Point your phone.' : 'Send this tab to your phone';
  $('ico').innerHTML = yt ? '<path d="M8 5.5v13l11-6.5z" fill="#fff" stroke="none"/>' : '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.2 3 14.8 0 18M12 3c-3 3.2-3 14.8 0 18"/>';
  $('title').textContent = s.title || s.url || 'Open a website to beam it';
  $('state').textContent = on ? 'Live' : 'Idle';
  $('mode').textContent = s.mode === 'offline' ? 'Offline mode' : 'Encrypted';
  const k = $('keys'); k.innerHTML = s.key ? s.key.split('+').map(x => '<kbd>' + x + '</kbd>').join('') : '<span class="set">Set shortcut</span>';
  $('chip').classList.toggle('on', on);
  $('goTxt').textContent = on ? 'Stop' : 'Beam';
  $('icoGo').style.display = on ? 'none' : ''; $('icoStop').style.display = on ? '' : 'none';
  if (s.ok === false) { $('go').disabled = true; $('err').style.display = 'block'; $('err').textContent = s.reason; $('title').textContent = s.reason; }
}
function refresh() { chrome.runtime.sendMessage({ type: 'state' }, render); }
$('go').onclick = () => chrome.runtime.sendMessage({ type: 'toggle', want: !on }, r => { if (!r.ok) { $('err').style.display = 'block'; $('err').textContent = r.reason; } setTimeout(refresh, 150); });
chrome.storage.local.get('amp', ({ amp = 0.035 }) => {
  for (const b of $('seg').children) { b.classList.toggle('sel', +b.dataset.a === amp); b.onclick = () => { for (const x of $('seg').children) x.classList.remove('sel'); b.classList.add('sel'); $('ampTxt').textContent = names[b.dataset.a]; chrome.runtime.sendMessage({ type: 'amp', amp: +b.dataset.a }); }; }
  $('ampTxt').textContent = names[String(amp)] || 'Balanced';
});
$('keys').onclick = () => chrome.runtime.sendMessage({ type: 'shortcuts' });
refresh(); setInterval(refresh, 1000);

