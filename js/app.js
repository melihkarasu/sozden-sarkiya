/* Standalone Runtime Shim (sozden-sarkiya) — zero-backend, zero-login, localStorage-only via VibeRuntime */
window.__VIBE_STANDALONE__ = true;
window.__VIBE_APP_ID__ = "sozden-sarkiya";
if (typeof window.isLoggedIn !== 'function') window.isLoggedIn = function () { return false; };
if (typeof window.getCurrentUser !== 'function') window.getCurrentUser = function () { return null; };
if (typeof window.syncAppUserData !== 'function') window.syncAppUserData = async function () { return null; };
if (typeof window.saveAppUserData !== 'function') window.saveAppUserData = async function (aid, k, v) {
  return window.VibeRuntime ? window.VibeRuntime.storage.set(aid, k, v) : false;
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeCopyToClipboard(text, msg) {
  if (window.copyToClipboard) {
    window.copyToClipboard(text, msg);
    return;
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => {
      if (window.showToast) window.showToast('' + (msg || 'Panoya kopyalandı!'));
    }).catch(() => fallbackExecCopy(text, msg));
  } else {
    fallbackExecCopy(text, msg);
  }
}
function fallbackExecCopy(text, msg) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand('copy');
    if (window.showToast) window.showToast('' + (msg || 'Panoya kopyalandı!'));
  } catch(e) {
    if (window.showToast) window.showToast('Kopyalama başarısız');
  }
  document.body.removeChild(ta);
}

let currentResults = [];
        let currentModalSong = null;
        let playingAudioUrl = null;

        // 1. Arama Fonksiyonu
        async function searchMusic() {
          const query = document.getElementById('input-lyrics-search').value.trim();
          if (!query) return;

          showLoading(true);

          try {
            // 1. Adım: LRCLIB üzerinden şarkı sözü arama
            const lrcRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`);
            const lrcData = await lrcRes.json();

            // 2. Adım: iTunes üzerinden ses önizlemesi ve albüm kapakları arama
            const itunesRes = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=song&limit=25`);
            const itunesData = await itunesRes.json();

            const itunesMap = {};
            if (itunesData.results) {
              itunesData.results.forEach(it => {
                const key = (it.trackName + ' ' + it.artistName).toLowerCase();
                itunesMap[key] = it;
              });
            }

            // Birleştir ve normalleştir
            const combined = [];
            const seen = new Set();

            if (Array.isArray(lrcData)) {
              lrcData.forEach(item => {
                const tName = item.trackName || item.name;
                const aName = item.artistName;
                const pairKey = (tName + ' ' + aName).toLowerCase();

                if (!seen.has(pairKey)) {
                  seen.add(pairKey);

                  // iTunes eşleşmesi ara
                  let matchedItunes = itunesMap[pairKey];
                  if (!matchedItunes && itunesData.results) {
                    matchedItunes = itunesData.results.find(it => 
                      it.trackName.toLowerCase().includes(tName.toLowerCase()) || 
                      tName.toLowerCase().includes(it.trackName.toLowerCase())
                    );
                  }

                  combined.push({
                    id: item.id,
                    trackName: tName,
                    artistName: aName,
                    albumName: item.albumName || (matchedItunes ? matchedItunes.collectionName : ''),
                    duration: item.duration,
                    plainLyrics: item.plainLyrics || 'Şarkı sözü bulunamadı.',
                    cover: matchedItunes ? matchedItunes.artworkUrl100.replace('100x100bb', '400x400bb') : 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=400&auto=format&fit=crop&q=80',
                    previewUrl: matchedItunes ? matchedItunes.previewUrl : null,
                    genre: matchedItunes ? matchedItunes.primaryGenreName : 'Müzik',
                    year: matchedItunes && matchedItunes.releaseDate ? matchedItunes.releaseDate.substring(0, 4) : ''
                  });
                }
              });
            }

            // Eğer LRCLIB az sonuç verdiyse iTunes sonuçlarını da ekle
            if (itunesData.results) {
              itunesData.results.forEach(it => {
                const pairKey = (it.trackName + ' ' + it.artistName).toLowerCase();
                if (!seen.has(pairKey) && combined.length < 20) {
                  seen.add(pairKey);
                  combined.push({
                    id: 'itunes_' + it.trackId,
                    trackName: it.trackName,
                    artistName: it.artistName,
                    albumName: it.collectionName,
                    duration: Math.round(it.trackTimeMillis / 1000),
                    plainLyrics: null,
                    cover: it.artworkUrl100.replace('100x100bb', '400x400bb'),
                    previewUrl: it.previewUrl,
                    genre: it.primaryGenreName,
                    year: it.releaseDate ? it.releaseDate.substring(0, 4) : ''
                  });
                }
              });
            }

            currentResults = combined;
            renderResults(combined, query);
          } catch (err) {
            console.error(err);
            showLoading(false);
          }
        }

        function quickSearch(term) {
          document.getElementById('input-lyrics-search').value = term;
          searchMusic();
        }

        function showLoading(show) {
          document.getElementById('loading-spinner').className = show ? 'py-16 text-center text-mistral-slate text-sm flex flex-col items-center gap-3' : 'hidden';
          if (show) {
            document.getElementById('music-results-grid').replaceChildren();
            document.getElementById('empty-state').classList.add('hidden');
            document.getElementById('results-count').innerText = 'Aranıyor...';
          }
        }

        // 2. Kartları Ekrana Çiz
        function renderResults(list, query) {
          showLoading(false);
          const grid = document.getElementById('music-results-grid');
          const countEl = document.getElementById('results-count');
          const emptyEl = document.getElementById('empty-state');

          if (!list || list.length === 0) {
            grid.replaceChildren();
            countEl.innerText = '0 şarkı bulundu';
            emptyEl.classList.remove('hidden');
            return;
          }

          emptyEl.classList.add('hidden');
          countEl.innerText = `${list.length} eşleşen şarkı listelendi`;

          window.__renderedResults = list;
          window.vibeSetHTML(grid, list.map((item, idx) => {
            const hasPreview = !!item.previewUrl;
            return `
              <div class="song-card p-4 rounded-2xl bg-white border border-mistral-hairline hover:border-pink-500/50 transition-all duration-300 shadow-lg flex flex-col justify-between group">
                <div>
                  <div class="relative w-full aspect-square rounded-xl overflow-hidden mb-3 bg-white shadow">
                    <img src="${/^https?:\/\//i.test(String(item.cover || '')) ? escapeHtml(item.cover) : ''}" alt="${escapeHtml(item.trackName)}" class="w-full h-full object-cover">
                    
                    ${hasPreview ? `
                      <div class="play-overlay absolute inset-0 bg-black/40 opacity-0 transition-opacity flex items-center justify-center">
                        <button data-vibe-onclick="playPreviewByContext|s:cmVzdWx0cw==|n:${idx}" class="w-12 h-12 rounded-full bg-pink-500 hover:bg-pink-400 text-white flex items-center justify-center shadow-lg transition transform hover:scale-110">
                          ▶
                        </button>
                      </div>
                    ` : ''}
                  </div>

                  <h3 class="font-bold text-sm text-mistral-ink group-hover:text-pink-400 transition truncate">${escapeHtml(item.trackName)}</h3>
                  <p class="text-xs text-pink-400/90 font-medium truncate mt-0.5">${escapeHtml(item.artistName)}</p>
                  <p class="text-[11px] text-mistral-slate truncate mt-0.5">${escapeHtml(item.albumName || 'Single')}</p>
                </div>

                <div class="pt-3 border-t border-mistral-hairline flex items-center justify-between mt-3">
                  <button data-vibe-onclick="openLyricsModal|n:${idx}" class="text-xs text-pink-400 hover:text-pink-300 font-semibold transition">
                    Sözleri Oku &rarr;
                  </button>
                  <button data-vibe-onclick="quickSaveSong|n:${idx}" class="text-xs text-mistral-slate hover:text-amber-600 transition p-1" title="Çalma Listeme Kaydet"><svg class="w-4 h-4 inline-block shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/></svg></button>
                </div>
              </div>
            `;
          }).join(''));
        }

        // 3. Ses Önizleme Çalar (30s Audio Player)
        // Baglam-tabanli guvenli onizleme (apostroflu sarki adlari HTML'i kiramaz)
        window.playPreviewByContext = playPreviewByContext;
        function playPreviewByContext(context, idx) {
          if (context === 'results') {
            const item = (window.__renderedResults || [])[idx];
            if (item && item.previewUrl) playAudioPreview(item.previewUrl, item.trackName, item.artistName);
          } else if (context === 'playlist') {
            const song = (window.__renderedPlaylist || [])[idx];
            if (song && song.previewUrl) playAudioPreview(song.previewUrl, song.trackName, song.artistName);
          }
        }

        function playPreviewFromCurrentSong() {
          if (currentModalSong && currentModalSong.previewUrl) {
            playAudioPreview(currentModalSong.previewUrl, currentModalSong.trackName, currentModalSong.artistName);
          }
        }

        function playAudioPreview(url, trackName, artistName) {
          const audio = document.getElementById('global-audio');
          const bar = document.getElementById('global-player-bar');
          const btn = document.getElementById('btn-global-play');
          const tName = document.getElementById('global-track-name');
          const aName = document.getElementById('global-artist-name');

          if (playingAudioUrl === url && !audio.paused) {
            audio.pause();
            btn.innerText = '▶';
            return;
          }

          audio.src = url;
          audio.play();
          playingAudioUrl = url;

          bar.classList.remove('hidden');
          bar.classList.add('flex');
          btn.innerText = '';
          tName.innerText = trackName;
          aName.innerText = artistName;

          showToast(`Çalıyor: ${trackName} - ${artistName}`);
        }

        function toggleGlobalAudio() {
          const audio = document.getElementById('global-audio');
          const btn = document.getElementById('btn-global-play');
          if (audio.paused) {
            audio.play();
            btn.innerText = '';
          } else {
            audio.pause();
            btn.innerText = '▶';
          }
        }

        function onAudioEnded() {
          const btn = document.getElementById('btn-global-play');
          if (btn) btn.innerText = '▶';
          playingAudioUrl = null;
        }

        // 4. Şarkı Sözü Detay Modalı
        window.openLyricsModal = openLyricsModal;
        async function openLyricsModal(idx) {
          const song = currentResults[idx];
          if (!song) return;

          currentModalSong = song;

          document.getElementById('modal-cover-img').src = song.cover;
          document.getElementById('modal-song-title').innerText = song.trackName;
          document.getElementById('modal-artist-title').innerText = song.artistName;
          document.getElementById('modal-album-title').innerText = song.albumName ? `Albüm: ${song.albumName}` : '';
          document.getElementById('modal-genre-badge').innerText = song.genre || 'Müzik';
          document.getElementById('modal-year-badge').innerText = song.year || '';

          // Ses önizleme butonu
          const prevBox = document.getElementById('modal-preview-btn-container');
          if (song.previewUrl) {
            window.vibeSetHTML(prevBox, `
              <button data-vibe-onclick="playPreviewFromCurrentSong" class="px-3 py-2 rounded-xl bg-pink-500 hover:bg-pink-400 text-white text-xs font-semibold flex items-center gap-1.5 transition shadow">
                <span>▶</span> 30s Dinle
              </button>
            `);
          } else {
            prevBox.replaceChildren();
          }

          // Sözleri göster veya çek
          const lyricsBody = document.getElementById('modal-lyrics-body');
          if (song.plainLyrics) {
            lyricsBody.innerText = song.plainLyrics;
          } else {
            lyricsBody.innerText = 'Sözler yükleniyor...';
            try {
              const res = await fetch(`https://lrclib.net/api/get?track_name=${encodeURIComponent(song.trackName)}&artist_name=${encodeURIComponent(song.artistName)}`);
              const lrc = await res.json();
              song.plainLyrics = lrc.plainLyrics || 'Bu parça için şarkı sözü bulunamadı.';
              lyricsBody.innerText = song.plainLyrics;
            } catch(e) {
              lyricsBody.innerText = 'Şarkı sözleri yüklenemedi.';
            }
          }

          updateModalFavButtonState();
          document.getElementById('lyrics-modal').classList.remove('hidden');
        }

        function closeModal() {
          document.getElementById('lyrics-modal').classList.add('hidden');
          currentModalSong = null;
        }

        // 5. Kayıtlı Çalma Listem (Veritabanı Senkronizasyonu - user_app_data)
        const APP_ID = 'sozden-sarkiya';
        const PLAYLIST_KEY = 'sarki_playlist_v1';
        let savedPlaylist = [];

        function isMuzikStandalone() {
          return Boolean((window.VibeRuntime && window.VibeRuntime.isStandalone) || window.__VIBE_STANDALONE__ === true);
        }

        function getAuthHeader() {
          const token = (typeof localStorage !== 'undefined' && localStorage.getItem('vibe_token')) || '';
          return token ? { 'Authorization': 'Bearer ' + token } : {};
        }

        async function loadPlaylistFromDb() {
          if (isMuzikStandalone()) {
            try {
              const stored = window.VibeRuntime && window.VibeRuntime.storage
                ? window.VibeRuntime.storage.get(APP_ID, PLAYLIST_KEY, null)
                : JSON.parse(localStorage.getItem('vibe_sa:' + APP_ID + ':' + PLAYLIST_KEY) || 'null');
              savedPlaylist = Array.isArray(stored) ? stored : [];
            } catch(e) { savedPlaylist = []; }
            renderSavedSongs();
            return;
          }
          try {
            const res = await fetch('/api/user-data/' + encodeURIComponent(APP_ID), {
              headers: getAuthHeader(),
              credentials: 'include'
            });
            if (res.ok) {
              const json = await res.json();
              if (json && json.success && json.data && Array.isArray(json.data[PLAYLIST_KEY])) {
                savedPlaylist = json.data[PLAYLIST_KEY];
              }
            }
          } catch(e) {
            console.warn('[SozdenSarkiya] Veritabanından çalma listesi alınamadı:', e.message);
          }
          renderSavedSongs();
        }

        async function persistPlaylistToDb(listOverride) {
          const payload = Array.isArray(listOverride) ? listOverride : savedPlaylist;
          if (isMuzikStandalone()) {
            try {
              if (window.VibeRuntime && window.VibeRuntime.storage) {
                const ok = await window.VibeRuntime.storage.set(APP_ID, PLAYLIST_KEY, payload);
                if (!ok) { showToast('Tarayıcı depolama alanı dolu veya yazılamıyor.'); return false; }
                return true;
              }
              localStorage.setItem('vibe_sa:' + APP_ID + ':' + PLAYLIST_KEY, JSON.stringify(payload));
              return true;
            } catch(e) {
              showToast('Tarayıcı depolama alanı dolu veya yazılamıyor.');
              return false;
            }
          }
          try {
            const res = await fetch('/api/user-data/' + encodeURIComponent(APP_ID), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...getAuthHeader()
              },
              credentials: 'include',
              body: JSON.stringify({ key: PLAYLIST_KEY, value: payload })
            });
            if (res.status === 401) { showToast('Çalma listenizin kaydedilmesi için giriş yapmanız gerekiyor.'); return false; }
            if (res.status === 413) { showToast('Çalma listesi boyutu sunucu sınırını (16 KB) aşıyor.'); return false; }
            if (!res.ok) { showToast('Sunucuya kaydedilemedi (HTTP ' + res.status + ').'); return false; }
            return true;
          } catch(e) {
            console.error('[SozdenSarkiya] Veritabanına kaydetme hatası:', e.message);
            showToast('Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.');
            return false;
          }
        }

        function getSavedSongs() {
          return savedPlaylist;
        }

        async function toggleModalFavorite() {
          if (!currentModalSong) return;
          const exists = savedPlaylist.some(s => s.trackName === currentModalSong.trackName && s.artistName === currentModalSong.artistName);
          const next = exists
            ? savedPlaylist.filter(s => !(s.trackName === currentModalSong.trackName && s.artistName === currentModalSong.artistName))
            : [{
                trackName: currentModalSong.trackName,
                artistName: currentModalSong.artistName,
                albumName: currentModalSong.albumName,
                cover: currentModalSong.cover,
                previewUrl: currentModalSong.previewUrl,
                plainLyrics: currentModalSong.plainLyrics,
                date: new Date().toLocaleDateString('tr-TR')
              }, ...savedPlaylist];
          const ok = await persistPlaylistToDb(next);
          if (!ok) return;
          savedPlaylist = next;
          showToast(exists ? 'Çalma listesinden çıkarıldı.' : 'Çalma listenize eklendi!');
          updateModalFavButtonState();
          renderSavedSongs();
        }

        window.quickSaveSong = quickSaveSong;
        async function quickSaveSong(idx) {
          const song = currentResults[idx];
          if (!song) return;

          if (savedPlaylist.some(s => s.trackName === song.trackName && s.artistName === song.artistName)) {
            showToast('Bu parça zaten listenizde var.');
            return;
          }

          const next = [{
            trackName: song.trackName,
            artistName: song.artistName,
            albumName: song.albumName,
            cover: song.cover,
            previewUrl: song.previewUrl,
            plainLyrics: song.plainLyrics,
            date: new Date().toLocaleDateString('tr-TR')
          }, ...savedPlaylist];

          const ok = await persistPlaylistToDb(next);
          if (!ok) return;
          savedPlaylist = next;
          showToast(`"${song.trackName}" çalma listenize eklendi!`);
          renderSavedSongs();
        }

        function updateModalFavButtonState() {
          if (!currentModalSong) return;
          const isSaved = savedPlaylist.some(s => s.trackName === currentModalSong.trackName && s.artistName === currentModalSong.artistName);
          const icon = document.getElementById('modal-fav-icon');
          const text = document.getElementById('modal-fav-text');

          if (isSaved) {
            icon.innerText = '';
            text.innerText = 'Listenizde Kayıtlı';
          } else {
            icon.innerText = '';
            text.innerText = 'Listeme Ekle';
          }
        }

        function renderSavedSongs() {
          const grid = document.getElementById('saved-songs-grid');
          const empty = document.getElementById('saved-songs-empty');
          if (!grid || !empty) return;

          if (savedPlaylist.length === 0) {
            grid.replaceChildren();
            empty.classList.remove('hidden');
            return;
          }

          empty.classList.add('hidden');
          window.vibeSetHTML(grid, savedPlaylist.map((song, idx) => `
            <div class="p-3 rounded-2xl bg-white border border-mistral-hairline flex items-center justify-between gap-3 group hover:border-pink-300 transition">
              <div class="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 bg-white">
                <img src="${/^https?:\/\//i.test(String(song.cover || '')) ? escapeHtml(song.cover) : ''}" alt="${escapeHtml(song.trackName)}" class="w-full h-full object-cover">
                ${song.previewUrl ? `
                  <button data-vibe-onclick="playPreviewByContext|s:cGxheWxpc3Q=|n:${idx}" class="absolute inset-0 bg-black/40 hover:bg-black/20 flex items-center justify-center text-white text-xs transition">
                    ▶
                  </button>
                ` : ''}
              </div>
              <div class="flex-1 min-w-0 cursor-pointer" data-song-index="${idx}" data-vibe-onclick="openLyricsByIndex|n:${idx}">
                <h4 class="font-bold text-xs text-mistral-ink truncate group-hover:text-pink-600 transition">${escapeHtml(song.trackName)}</h4>
                <p class="text-[11px] text-mistral-slate truncate">${escapeHtml(song.artistName)}</p>
              </div>
              <button data-vibe-onclick="removeSavedSong|n:${idx}" class="text-mistral-stone hover:text-rose-500 p-1 rounded-lg hover:bg-rose-50 transition" title="Listeden çıkar"><svg class="w-3.5 h-3.5 inline-block shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
            </div>
          `).join(''));
        }

        // Çalma listesi kartı: şarkı sözlerini index ile aç (CSP göçü helper'ı)
        async function openLyricsByIndex(idx) {
          const song = savedPlaylist[Number(idx)];
          if (!song) return;
          const i = currentResults.findIndex(s => s.trackName === song.trackName && s.artistName === song.artistName);
          if (i >= 0) { await openLyricsModal(i); return; }
          // Sonuçlarda yoksa geçici listeye al
          currentResults.unshift(song);
          await openLyricsModal(0);
        }
        window.openLyricsByIndex = openLyricsByIndex;

        window.removeSavedSong = removeSavedSong;
        async function removeSavedSong(idx) {
          const next = savedPlaylist.filter((_, i) => i !== idx);
          const ok = await persistPlaylistToDb(next);
          if (!ok) return;
          savedPlaylist = next;
          renderSavedSongs();
        }

        async function clearAllSavedSongs() {
          if (savedPlaylist.length === 0) { showToast('Çalma listeniz zaten boş.'); return; }
          const okConfirm = window.VibeRuntime && window.VibeRuntime.confirm
            ? await window.VibeRuntime.confirm('Tüm çalma listenizi silmek istediğinize emin misiniz?', { title: 'Çalma Listesini Temizle', confirmLabel: 'Tümünü Sil' })
            : false;
          if (!okConfirm) return;
          if (isMuzikStandalone()) {
            if (window.VibeRuntime && window.VibeRuntime.storage) await window.VibeRuntime.storage.remove(APP_ID, PLAYLIST_KEY);
            else localStorage.removeItem('vibe_sa:' + APP_ID + ':' + PLAYLIST_KEY);
            savedPlaylist = [];
            renderSavedSongs();
            showToast('Çalma listeniz temizlendi.');
            return;
          }
          try {
            const res = await fetch('/api/user-data/' + encodeURIComponent(APP_ID) + '/' + encodeURIComponent(PLAYLIST_KEY), {
              method: 'DELETE',
              headers: getAuthHeader(),
              credentials: 'include'
            });
            if (!res.ok) { showToast('Çalma listesi sunucuda temizlenemedi (HTTP ' + res.status + ').'); return; }
            savedPlaylist = [];
            renderSavedSongs();
            showToast('Çalma listeniz temizlendi.');
          } catch(e) {
            showToast('Sunucuya ulaşılamadı. Çalma listesi temizlenemedi.');
          }
        }

        function copyLyrics() {
          if (!currentModalSong || !currentModalSong.plainLyrics) return;
          safeCopyToClipboard(currentModalSong.plainLyrics, 'Şarkı sözleri panoya kopyalandı!');
        }

        function showToast(msg) {
          const toast = document.getElementById('music-toast');
          toast.innerText = msg;
          toast.classList.remove('hidden');
          setTimeout(() => toast.classList.add('hidden'), 3500);
        }

        // Başlangıç
        document.addEventListener('DOMContentLoaded', () => {
          searchMusic();
          loadPlaylistFromDb();
        });
window.playPreviewFromCurrentSong = playPreviewFromCurrentSong;
