chrome.storage.local.get(["token", "lastRun", "lastError", "progress"]).then((s) => {
  const el = document.getElementById("s");
  if (!s.token) { el.innerHTML = '<span class="err">Eşleşmedi.</span> Panelde Mağaza analizi sayfasını aç, köprü kendiliğinden eşleşir.'; return; }
  const p = s.progress;
  let t = '<span class="ok">Panele bağlı.</span>';
  if (p?.state === "running") t += "<br>Çalışıyor: " + p.msg;
  else if (s.lastError) t += '<br><span class="err">Son hata:</span> ' + s.lastError;
  if (s.lastRun) t += "<br><span class='k'>Son çekim: " + new Date(s.lastRun).toLocaleString("tr-TR") + "</span>";
  el.innerHTML = t;
});
