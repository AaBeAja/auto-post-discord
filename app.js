const express = require('express');
const app = express();
const PORT = process.env.PORT || 3000;

// Pengaturan diambil dari Environment Variables Render
const WEB_PASS = process.env.WEB_PASS || 'admin123';
const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

// Memisahkan daftar CHANNEL_ID berdasarkan koma (,)
const CHANNEL_IDS = process.env.CHANNEL_ID 
  ? process.env.CHANNEL_ID.split(',').map(id => id.trim()).filter(id => id) 
  : [];

// Memisahkan daftar MESSAGE_TEXT berdasarkan tanda ||
const MESSAGES = process.env.MESSAGE_TEXT 
  ? process.env.MESSAGE_TEXT.split('||').map(msg => msg.trim()).filter(msg => msg) 
  : [];

const DELAY_SECONDS = parseInt(process.env.DELAY_SECONDS || '60', 10);

let logs = [];
let nextPostTime = null;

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

// 2. Fungsi Kirim Pesan Berbeda ke Tiap Channel
async function kirimPesanDiscord() {
  if (!DISCORD_TOKEN || CHANNEL_IDS.length === 0 || MESSAGES.length === 0) {
    addLog('⚠️ Gagal: DISCORD_TOKEN, CHANNEL_ID, atau MESSAGE_TEXT belum diisi di Render.');
    return;
  }

  for (let i = 0; i < CHANNEL_IDS.length; i++) {
    const id = CHANNEL_IDS[i];
    // Ambil pesan sesuai urutan channel; jika pesan lebih sedikit dari channel, pakai pesan pertama
    const teksPesan = MESSAGES[i] || MESSAGES[0];

    try {
      const response = await fetch(`https://discord.com{id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': DISCORD_TOKEN,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content: teksPesan })
      });

      if (response.ok) {
        addLog(`✅ Berhasil kirim ke channel ${id}: "${teksPesan.substring(0, 25)}..."`);
      } else {
        const errData = await response.text();
        addLog(`❌ Gagal di channel ${id} (Status ${response.status}): ${errData}`);
      }
    } catch (error) {
      addLog(`❌ Error koneksi di channel ${id}: ${error.message}`);
    }

    // Jeda 3 detik antar-channel
    if (i < CHANNEL_IDS.length - 1) {
      await sleep(3000);
    }
  }
  
  nextPostTime = Date.now() + (DELAY_SECONDS * 1000);
}

// Jalankan timer server secara mandiri
if (DISCORD_TOKEN && CHANNEL_IDS.length > 0 && MESSAGES.length > 0) {
  addLog(`🚀 Server dimulai. Target ${CHANNEL_IDS.length} channel, ulang tiap ${DELAY_SECONDS} detik.`);
  kirimPesanDiscord();
  setInterval(kirimPesanDiscord, DELAY_SECONDS * 1000);
} else {
  addLog('⏸️ Bot standby. Silakan lengkapi Environment Variables di dashboard Render.');
}

// 3. Halaman Web Dashboard Khusus Pantau Log
app.get('/', (req, res) => {
  const sisaDetik = nextPostTime ? Math.max(0, Math.round((nextPostTime - Date.now()) / 1000)) : 0;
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
        <div>Status Timer: <span class="timer">Kirim berikutnya dalam ~${sisaDetik} detik</span></div>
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
