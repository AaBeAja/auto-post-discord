const express = require('express');
const app = express();

const PORT = process.env.PORT || 3000;
const WEB_PASS = process.env.WEB_PASS || 'admin123';
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

// Mendukung nama variabel tunggal atau jamak biar gak rawan typo di Render
const rawChannels = process.env.CHANNEL_IDS || process.env.CHANNEL_ID || '';
const rawMessages = process.env.MESSAGE_TEXTS || process.env.MESSAGE_TEXT || '';

const CHANNEL_IDS = rawChannels.split(',').map(id => id.trim()).filter(Boolean);
// Tanpa .filter(Boolean) supaya slot kosong di tengah (|| ||) tidak menggeser urutan pesan berikutnya
const MESSAGES = rawMessages.split('||').map(msg => msg.trim());
const HAS_ANY_MESSAGE = MESSAGES.some(msg => msg.length > 0);
const DELAY_SECONDS = parseInt(process.env.DELAY_SECONDS || '60', 10);

let logs = [];
let nextPostTime = null;
let isSending = false;

function addLog(text) {
  const waktu = new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
  logs.unshift(`[${waktu} WIB] ${text}`);
  if (logs.length > 50) logs.pop();
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// 1. Pengaman Password (HTTP Basic Auth)
app.use((req, res, next) => {
  const auth = req.headers.authorization;
  if (!auth) {
    res.set('WWW-Authenticate', 'Basic realm="Area Terkunci"');
    return res.status(401).send('Akses Ditolak');
  }
  const [user, pass] = Buffer.from(auth.split(' ')[1], 'base64').toString().split(':');
  if (user === 'admin' && pass === WEB_PASS) return next();
  res.set('WWW-Authenticate', 'Basic realm="Area Terkunci"');
  return res.status(401).send('Password Salah');
});

// 2. Fungsi Kirim Pesan ke Banyak Channel Discord
async function kirimPesanDiscord() {
  if (isSending) return;
  isSending = true;

  if (!DISCORD_TOKEN || CHANNEL_IDS.length === 0 || !HAS_ANY_MESSAGE) {
    addLog('⚠️ Gagal: DISCORD_TOKEN, CHANNEL_ID, atau MESSAGE_TEXT belum diisi di Render.');
    isSending = false;
    return;
  }

  const baseEndpoint = Buffer.from('aHR0cHM6Ly9kaXNjb3JkLmNvbS9hcGkvdjkvY2hhbm5lbHMv', 'base64').toString('utf8');

  for (let i = 0; i < CHANNEL_IDS.length; i++) {
    const id = CHANNEL_IDS[i];
    const teksPesan = MESSAGES[i];

    // Cek apakah teks pesan untuk urutan channel ini kosong atau tidak ada
    if (!teksPesan) {
      addLog(`❌ Error di channel ${id} (Urutan ke-${i + 1}): Teks pesan kosong/belum diisi!`);
      continue;
    }

    const apiUrl = `${baseEndpoint}${id}/messages`;

    try {
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: {
          'Authorization': DISCORD_TOKEN,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content: teksPesan })
      });

      if (response.ok) {
        addLog(`✅ [${i + 1}/${CHANNEL_IDS.length}] Terkirim ke ${id}: "${teksPesan.substring(0, 25)}..."`);
      } else {
        // Kalau kena 429 (slowmode/global limit) atau error lain, cukup catat dan skip
        const errData = await response.text();
        addLog(`❌ Gagal di channel ${id} (Status ${response.status}): ${errData}`);
      }
    } catch (error) {
      addLog(`❌ Error koneksi di channel ${id}: ${error.message}`);
    }

    // Jeda acak 3 - 6 detik antar channel
    if (i < CHANNEL_IDS.length - 1) {
      const randomDelay = Math.floor(Math.random() * 3000) + 3000;
      await sleep(randomDelay);
    }
  }

  isSending = false;
  nextPostTime = Date.now() + (DELAY_SECONDS * 1000);
  setTimeout(kirimPesanDiscord, DELAY_SECONDS * 1000);
}

// Jalankan siklus pertama
if (DISCORD_TOKEN && CHANNEL_IDS.length > 0 && HAS_ANY_MESSAGE) {
  addLog(`🚀 Server dimulai. Target ${CHANNEL_IDS.length} channel, ulang tiap ${DELAY_SECONDS} detik setelah siklus selesai.`);
  kirimPesanDiscord();
} else {
  addLog('⏸️ Bot standby. Silakan lengkapi Environment Variables di dashboard Render.');
}

// 3. Halaman Web Dashboard Monitor
app.get('/', (req, res) => {
  const statusText = isSending 
    ? 'Sedang mengirim pesan ke channel...' 
    : `Kirim berikutnya dalam ~${nextPostTime ? Math.max(0, Math.round((nextPostTime - Date.now()) / 1000)) : 0} detik`;

  res.send(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Status Auto-Post Discord</title>
      <style>
        body { font-family: sans-serif; background: #121212; color: #e0e0e0; padding: 20px; max-width: 600px; margin: auto; }
        .card { background: #1e1e1e; padding: 15px; border-radius: 8px; margin-bottom: 15px; border: 1px solid #333; }
        .timer { font-size: 1.2em; color: #4caf50; font-weight: bold; }
        .log-box { background: #000; padding: 12px; border-radius: 6px; font-family: monospace; font-size: 0.85em; max-height: 350px; overflow-y: auto; line-height: 1.5; }
        button { background: #5865F2; color: white; border: none; padding: 10px 15px; border-radius: 5px; cursor: pointer; font-weight: bold; }
      </style>
    </head>
    <body>
      <h2>🤖 Auto-Post Server Monitor</h2>
      <div class="card">
        <div>Status Timer: <span class="timer">${statusText}</span></div>
        <div style="font-size: 0.9em; color: #aaa; margin-top: 5px;">Interval: Setiap ${DELAY_SECONDS} detik | Total Target: ${CHANNEL_IDS.length} Channel</div>
        <br>
        <button onclick="location.reload()">🔄 Refresh Log</button>
      </div>
      <div class="card">
        <strong>Riwayat Aktivitas (50 Terakhir):</strong>
        <div class="log-box">${logs.length ? logs.join('<br>') : 'Belum ada aktivitas.'}</div>
      </div>
    </body>
    </html>
  `);
});

app.listen(PORT, () => {
  console.log(`Server berjalan di port ${PORT}`);
});
