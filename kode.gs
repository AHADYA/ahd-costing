/**
 * =====================================================================
 * AHD Costing — Backend Google Apps Script (Kode.gs)
 * Sinkronisasi Dua Arah per Baris: Perjalanan, Armada, Paket, MasterBiaya
 * + Ringkasan Otomatis ke tab "Riwayat Simulasi" (tanpa _ dan tanpa JSON)
 * PT Ahadya Group Indonesia
 * =====================================================================
 */

const ID_SPREADSHEET = '1l8YV-TKCn8kA1vLe8_g4Ec4OeJslItieuSfNTlWJHrM';

const NAMA_SHEET = {
  USERS: 'Pengguna',
  TRIPS: 'Perjalanan',
  ARMADA: 'Armada',
  PACKAGES: 'Paket',
  MASTER_COSTS: 'MasterBiaya',
  RIWAYAT_SIMULASI: 'Riwayat Simulasi'
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('AHD Costing')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
}

function doPost(e) {
  const ALLOWED = {
    loginUser: loginUser,
    getState: getState,
    listTrips: listTrips,
    listArmada: listArmada,
    listPackages: listPackages,
    listMasterCosts: listMasterCosts,
    saveTrip: saveTrip,
    updateTripStatus: updateTripStatus,
    deleteTripRow: deleteTripRow,
    saveArmada: saveArmada,
    deleteArmada: deleteArmada,
    savePackage: savePackage,
    deletePackage: deletePackage,
    addMasterCost: addMasterCost,
    deleteMasterCost: deleteMasterCost
  };
  let payload = {};
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, message: 'Payload JSON tidak valid.' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  const fnName = String(payload.action || '').trim();
  const args = Array.isArray(payload.args) ? payload.args : [];
  if (!ALLOWED[fnName]) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, message: 'Aksi tidak diizinkan: ' + fnName }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  try {
    const result = ALLOWED[fnName].apply(null, args);
    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, message: 'Kesalahan server: ' + err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function ambilSpreadsheet_() {
  return SpreadsheetApp.openById(ID_SPREADSHEET);
}

function ambilAtauBuatSheet_(nama, header) {
  const ss = ambilSpreadsheet_();
  let sh = ss.getSheetByName(nama);
  if (!sh) {
    sh = ss.insertSheet(nama);
  }
  if (sh.getLastRow() === 0 && header && header.length) {
    sh.appendRow(header);
    sh.getRange(1, 1, 1, header.length).setFontWeight('bold');
  }
  return sh;
}

function bacaTabelObjek_(namaSheet, header) {
  const sh = ambilAtauBuatSheet_(namaSheet, header);
  const barisTerakhir = sh.getLastRow();
  if (barisTerakhir < 2) return [];
  const data = sh.getRange(1, 1, barisTerakhir, Math.max(sh.getLastColumn(), header.length)).getValues();
  const kolom = data[0].map(c => String(c || '').trim());
  const hasil = [];
  for (let i = 1; i < data.length; i++) {
    const baris = data[i];
    if (baris.every(sel => sel === '' || sel === null)) continue;
    const objek = {};
    kolom.forEach((namaKol, idx) => {
      if (namaKol) objek[namaKol] = baris[idx];
    });
    hasil.push(objek);
  }
  return hasil;
}

function ambilField_(baris, daftarKunci) {
  const peta = {};
  Object.keys(baris || {}).forEach(k => {
    peta[String(k).trim().toLowerCase()] = baris[k];
  });
  for (let i = 0; i < daftarKunci.length; i++) {
    const nilai = peta[String(daftarKunci[i]).toLowerCase()];
    if (nilai !== undefined && nilai !== null && String(nilai).trim() !== '') {
      return nilai;
    }
  }
  return '';
}

function ambilAngka_(nilai) {
  if (typeof nilai === 'number') return isFinite(nilai) ? nilai : 0;
  const bersih = String(nilai || '').replace(/[^\d.-]/g, '');
  const angka = Number(bersih);
  return isFinite(angka) ? angka : 0;
}

function parseJsonAman_(nilai, cadangan) {
  if (nilai === null || nilai === undefined || nilai === '') return cadangan;
  if (typeof nilai === 'object') return nilai;
  try {
    return JSON.parse(String(nilai));
  } catch (e) {
    return cadangan;
  }
}

function bacaAman_(fungsi, cadangan) {
  try {
    return fungsi();
  } catch (e) {
    Logger.log('Kesalahan bacaAman_: ' + e.message);
    return cadangan;
  }
}

/* ==================== AUTENTIKASI / SESI ==================== */
function buatToken_(username) {
  const token = Utilities.getUuid();
  CacheService.getScriptCache().put('tok_' + token, String(username), 21600); // 6 jam
  return token;
}

function cekAuth_(token) {
  if (!token) return null;
  return CacheService.getScriptCache().get('tok_' + token);
}

function responsTidakSah_() {
  return { ok: false, code: 'UNAUTHORIZED', message: 'Sesi login berakhir. Silakan login ulang.' };
}

function loginUser(username, password) {
  const u = String(username || '').trim();
  const p = String(password || '');
  if (!u || !p) {
    return { ok: false, message: 'Username dan password wajib diisi.' };
  }

  const sh = ambilAtauBuatSheet_(NAMA_SHEET.USERS, ['Username', 'Password', 'Nama Lengkap', 'Peran', 'Aktif', 'Terakhir Login']);
  if (sh.getLastRow() < 2) {
    sh.appendRow(['admin', '123', 'Ahmad Aditya', 'Pemilik & Operasional', true, '']);
  }

  const barisTerakhir = sh.getLastRow();
  const kolomTerakhir = Math.max(sh.getLastColumn(), 5);
  const data = sh.getRange(1, 1, barisTerakhir, kolomTerakhir).getValues();
  const header = data[0].map(c => String(c || '').trim().toLowerCase());

  for (let i = 1; i < data.length; i++) {
    const barisArr = data[i];
    if (barisArr.every(sel => sel === '' || sel === null)) continue;

    const objek = {};
    header.forEach((namaKol, idx) => {
      if (namaKol) objek[namaKol] = barisArr[idx];
    });

    const userBaris = String(ambilField_(objek, ['username', 'user', 'nama pengguna']) || '').trim();
    const passBaris = String(ambilField_(objek, ['password', 'pass', 'kata sandi']) ?? '');
    const aktifBaris = ambilField_(objek, ['active', 'aktif']);
    const aktif = aktifBaris === '' || aktifBaris === true ||
      ['true', '1', 'yes', 'ya', 'aktif'].includes(String(aktifBaris).trim().toLowerCase());

    if (userBaris.toLowerCase() === u.toLowerCase() && passBaris === p && aktif) {
      const namaLengkap = String(ambilField_(objek, ['name', 'nama lengkap', 'nama_lengkap', 'nama']) || userBaris);
      const peran = String(ambilField_(objek, ['role', 'peran', 'jabatan']) || 'Operasional');

      const idxLogin = header.findIndex(h => ['last_login', 'terakhir_login', 'terakhir login'].includes(h));
      if (idxLogin !== -1) {
        const waktuSekarang = Utilities.formatDate(
          new Date(),
          Session.getScriptTimeZone() || 'Asia/Jakarta',
          'dd/MM/yyyy HH:mm'
        );
        sh.getRange(i + 1, idxLogin + 1).setValue(waktuSekarang);
      }

      return {
        ok: true,
        token: buatToken_(userBaris),
        user: {
          username: userBaris,
          name: namaLengkap,
          role: peran
        }
      };
    }
  }

  return { ok: false, message: 'Username atau password salah.' };
}

/* ==================== STATUS & PEMBACA DATA ==================== */
function getState(token) {
  if (!cekAuth_(token)) return responsTidakSah_();
  return {
    ok: true,
    data: {
      trips: bacaAman_(ambilDaftarTrip_, []),
      armada: bacaAman_(ambilDaftarArmada_, []),
      packages: bacaAman_(ambilDaftarPaket_, []),
      masterCosts: bacaAman_(ambilDaftarMasterBiaya_, [])
    }
  };
}

function listTrips(token) {
  if (!cekAuth_(token)) return responsTidakSah_();
  return { ok: true, trips: bacaAman_(ambilDaftarTrip_, []) };
}

function listArmada(token) {
  if (!cekAuth_(token)) return responsTidakSah_();
  return { ok: true, armada: bacaAman_(ambilDaftarArmada_, []) };
}

function listPackages(token) {
  if (!cekAuth_(token)) return responsTidakSah_();
  return { ok: true, packages: bacaAman_(ambilDaftarPaket_, []) };
}

function listMasterCosts(token) {
  if (!cekAuth_(token)) return responsTidakSah_();
  return { ok: true, masterCosts: bacaAman_(ambilDaftarMasterBiaya_, []) };
}

/* ==================== PERJALANAN (TRIPS) ==================== */
const HEADER_TRIP = [
  'ID', 'Kode Layanan', 'Layanan', 'Nama Trip', 'Diperbarui', 'Peserta', 'Hari',
  'Jumlah Mobil', 'Extra TL', 'Mobil Manual', 'Margin', 'Diskon',
  'Biaya Tetap', 'Biaya Variabel', 'Pajak', 'HPP', 'Total Harga Jual', 'Status',
  'Parameter BBM (JSON)', 'Daftar Item (JSON)'
];

const HEADER_RIWAYAT_SIMULASI = [
  'Timestamp',
  'Nama Trip',
  'Mode Trip',
  'Kuota Pax',
  'Total Biaya Tetap',
  'Biaya Var Per Pax',
  'Margin Persen',
  'Harga Jual Per Pax',
  'BEP Pax'
];

function ambilDaftarTrip_() {
  return bacaTabelObjek_(NAMA_SHEET.TRIPS, HEADER_TRIP)
    .map(r => ({
      id: String(ambilField_(r, ['id', 'kode']) || '').trim(),
      serviceKey: String(ambilField_(r, ['servicekey', 'kode layanan', 'kode_layanan']) || 'open-trip').trim(),
      service: String(ambilField_(r, ['service', 'layanan']) || 'Open Trip').trim(),
      name: String(ambilField_(r, ['name', 'nama trip', 'nama_trip', 'nama']) || '').trim(),
      updatedAt: String(ambilField_(r, ['updatedat', 'diperbarui', 'terakhir diubah']) || '').trim(),
      pax: ambilAngka_(ambilField_(r, ['pax', 'peserta'])) || 1,
      days: ambilAngka_(ambilField_(r, ['days', 'hari'])) || 1,
      vehicleCount: ambilAngka_(ambilField_(r, ['vehiclecount', 'jumlah mobil', 'jumlah_mobil'])) || 1,
      extraTl: ambilAngka_(ambilField_(r, ['extratl', 'extra tl', 'extra_tl'])) || 0,
      vehicleManual: (() => {
        const v = ambilField_(r, ['vehiclemanual', 'mobil manual', 'mobil_manual']);
        return v === true || ['true', 'ya', 'yes', '1'].includes(String(v).trim().toLowerCase());
      })(),
      margin: ambilAngka_(ambilField_(r, ['margin'])),
      discount: ambilAngka_(ambilField_(r, ['discount', 'diskon'])),
      fixedCost: ambilAngka_(ambilField_(r, ['fixedcost', 'biaya tetap', 'biaya_tetap'])),
      varCost: ambilAngka_(ambilField_(r, ['varcost', 'biaya variabel', 'biaya_variabel'])),
      tax: ambilAngka_(ambilField_(r, ['tax', 'pajak'])),
      hpp: ambilAngka_(ambilField_(r, ['hpp'])),
      sellingTotal: ambilAngka_(ambilField_(r, ['sellingtotal', 'total harga jual', 'total_harga_jual'])),
      status: (() => { const s = String(ambilField_(r, ['status']) || 'Draft').trim(); return s.toLowerCase() === 'draf' ? 'Draft' : s; })(),
      bbmParams: parseJsonAman_(ambilField_(r, ['bbmparamsjson', 'parameter bbm (json)', 'parameter bbm']), null),
      items: parseJsonAman_(ambilField_(r, ['itemsjson', 'daftar item (json)', 'daftar item']), [])
    }))
    .filter(r => r.id !== '')
    .reverse();
}

function saveTrip(token, trip) {
  if (!cekAuth_(token)) return responsTidakSah_();
  if (!trip) return { ok: false, message: 'Data trip tidak valid.' };

  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.TRIPS, HEADER_TRIP);
    const waktuSekarang = Utilities.formatDate(
      new Date(),
      Session.getScriptTimeZone() || 'Asia/Jakarta',
      'yyyy-MM-dd HH:mm'
    );

    const idTrip = String(trip.id || '').trim() || ('TRIP-' + Date.now());
    const nilaiBaris = [
      idTrip,
      String(trip.serviceKey || 'open-trip').trim(),
      String(trip.service || 'Open Trip').trim(),
      String(trip.name || '').trim(),
      waktuSekarang,
      ambilAngka_(trip.pax) || 1,
      ambilAngka_(trip.days) || 1,
      ambilAngka_(trip.vehicleCount) || 1,
      ambilAngka_(trip.extraTl) || 0,
      Boolean(trip.vehicleManual),
      ambilAngka_(trip.margin),
      ambilAngka_(trip.discount),
      ambilAngka_(trip.fixedCost),
      ambilAngka_(trip.varCost),
      ambilAngka_(trip.tax),
      ambilAngka_(trip.hpp),
      ambilAngka_(trip.sellingTotal),
      String(trip.status || 'Draft').trim(),
      JSON.stringify(trip.bbmParams || null),
      JSON.stringify(trip.items || [])
    ];

    const barisTerakhir = sh.getLastRow();
    let barisDitemukan = -1;
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = 0; i < daftarId.length; i++) {
        if (String(daftarId[i][0] || '').trim().toLowerCase() === idTrip.toLowerCase()) {
          barisDitemukan = i + 2;
          break;
        }
      }
    }

    if (barisDitemukan !== -1) {
      sh.getRange(barisDitemukan, 1, 1, HEADER_TRIP.length).setValues([nilaiBaris]);
    } else {
      sh.appendRow(nilaiBaris);
    }

    // Simpan ringkasan bersih ke tab Riwayat Simulasi (tanpa tanda _ dan tanpa JSON)
    const shSim = ambilAtauBuatSheet_(NAMA_SHEET.RIWAYAT_SIMULASI, HEADER_RIWAYAT_SIMULASI);
    const paxSim = ambilAngka_(trip.pax) || 1;
    const fixedSim = ambilAngka_(trip.fixedCost);
    const varPerPaxSim = ambilAngka_(trip.varCost);
    const sellTotalSim = ambilAngka_(trip.sellingTotal);
    const pricePerPaxSim = Math.round(sellTotalSim / paxSim);
    const contributionSim = pricePerPaxSim - varPerPaxSim;
    const bepPaxSim = (contributionSim > 0 && fixedSim > 0)
      ? Math.ceil(fixedSim / contributionSim)
      : 0;

    shSim.appendRow([
      waktuSekarang,
      String(trip.name || 'Tanpa Nama').trim(),
      String(trip.service || 'Open Trip').trim(),
      paxSim,
      fixedSim,
      varPerPaxSim,
      ambilAngka_(trip.margin),
      pricePerPaxSim,
      bepPaxSim
    ]);

    return { ok: true, id: idTrip, trips: ambilDaftarTrip_() };
  } finally {
    kunci.releaseLock();
  }
}

function updateTripStatus(token, id, nextStatus) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.TRIPS, HEADER_TRIP);
    const barisTerakhir = sh.getLastRow();
    if (barisTerakhir < 2) return { ok: false, message: 'Trip tidak ditemukan.', trips: [] };

    const header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(c => String(c || '').trim().toLowerCase());
    const idxStatus = header.findIndex(h => h === 'status');
    const idxUpdate = header.findIndex(h => ['updatedat', 'diperbarui'].includes(h));
    if (idxStatus === -1 || idxUpdate === -1) {
      return { ok: false, message: 'Header kolom Status atau Diperbarui tidak ditemukan di sheet Perjalanan.', trips: ambilDaftarTrip_() };
    }
    const kolomStatus = idxStatus + 1;
    const kolomUpdate = idxUpdate + 1;

    const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
    const waktuSekarang = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
    const targetId = String(id || '').trim().toLowerCase();

    for (let i = 0; i < daftarId.length; i++) {
      if (String(daftarId[i][0] || '').trim().toLowerCase() === targetId) {
        sh.getRange(i + 2, kolomStatus).setValue(String(nextStatus || 'Draft'));
        sh.getRange(i + 2, kolomUpdate).setValue(waktuSekarang);
        return { ok: true, trips: ambilDaftarTrip_() };
      }
    }
    return { ok: false, message: 'Trip ' + id + ' tidak ditemukan di Google Sheets.', trips: ambilDaftarTrip_() };
  } finally {
    kunci.releaseLock();
  }
}

function deleteTripRow(token, id) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.TRIPS, HEADER_TRIP);
    const barisTerakhir = sh.getLastRow();
    const targetId = String(id || '').trim().toLowerCase();
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = daftarId.length - 1; i >= 0; i--) {
        if (String(daftarId[i][0] || '').trim().toLowerCase() === targetId) {
          sh.deleteRow(i + 2);
          break;
        }
      }
    }
    return { ok: true, trips: ambilDaftarTrip_() };
  } finally {
    kunci.releaseLock();
  }
}

/* ==================== ARMADA ==================== */
const HEADER_ARMADA = ['ID', 'Unit', 'Kapasitas (Pax)', 'Plat No', 'Tarif 24 Jam', 'Tarif 12 Jam', 'Status', 'Diperbarui'];

function ambilDaftarArmada_() {
  return bacaTabelObjek_(NAMA_SHEET.ARMADA, HEADER_ARMADA)
    .map(r => ({
      id: String(ambilField_(r, ['id', 'kode']) || '').trim(),
      name: String(ambilField_(r, ['unit', 'name', 'nama unit', 'nama_unit', 'nama']) || '').trim(),
      seat: ambilAngka_(ambilField_(r, ['kapasitas (pax)', 'kapasitas', 'seat', 'kursi'])) || 7,
      plat: String(ambilField_(r, ['plat no', 'plat', 'plat nomor', 'plat_nomor']) || '-').trim(),
      rate24: ambilAngka_(ambilField_(r, ['tarif 24 jam', 'rate24', 'tarif_24'])),
      rate12: ambilAngka_(ambilField_(r, ['tarif 12 jam', 'rate12', 'tarif_12'])),
      status: String(ambilField_(r, ['status']) || 'Aktif').trim()
    }))
    .filter(r => r.id !== '');
}

function saveArmada(token, record) {
  if (!cekAuth_(token)) return responsTidakSah_();
  if (!record || !record.id) return { ok: false, message: 'Data armada tidak valid.' };

  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.ARMADA, HEADER_ARMADA);
    const waktuSekarang = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');
    const nilaiBaris = [
      String(record.id).trim(),
      String(record.name || '').trim(),
      ambilAngka_(record.seat) || 7,
      String(record.plat || '-').trim(),
      ambilAngka_(record.rate24),
      ambilAngka_(record.rate12),
      String(record.status || 'Aktif').trim(),
      waktuSekarang
    ];

    const barisTerakhir = sh.getLastRow();
    let barisDitemukan = -1;
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = 0; i < daftarId.length; i++) {
        if (String(daftarId[i][0] || '').trim() === String(record.id).trim()) {
          barisDitemukan = i + 2;
          break;
        }
      }
    }

    if (barisDitemukan !== -1) {
      sh.getRange(barisDitemukan, 1, 1, HEADER_ARMADA.length).setValues([nilaiBaris]);
    } else {
      sh.appendRow(nilaiBaris);
    }

    return { ok: true, armada: ambilDaftarArmada_() };
  } finally {
    kunci.releaseLock();
  }
}

function deleteArmada(token, id) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.ARMADA, HEADER_ARMADA);
    const barisTerakhir = sh.getLastRow();
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = daftarId.length - 1; i >= 0; i--) {
        if (String(daftarId[i][0] || '').trim().toLowerCase() === String(id || '').trim().toLowerCase()) {
          sh.deleteRow(i + 2);
          break;
        }
      }
    }
    return { ok: true, armada: ambilDaftarArmada_() };
  } finally {
    kunci.releaseLock();
  }
}

/* ==================== PAKET ==================== */
const HEADER_PAKET = [
  'ID', 'Kode Layanan', 'Label Layanan', 'Nama Paket', 'Peserta', 'Hari',
  'Margin', 'Diskon', 'Kapasitas', 'Daftar Item (JSON)'
];

function ambilDaftarPaket_() {
  return bacaTabelObjek_(NAMA_SHEET.PACKAGES, HEADER_PAKET)
    .map(r => ({
      id: String(ambilField_(r, ['id', 'kode']) || '').trim(),
      serviceKey: String(ambilField_(r, ['servicekey', 'kode layanan', 'kode_layanan']) || 'open-trip').trim(),
      serviceLabel: String(ambilField_(r, ['servicelabel', 'label layanan', 'label_layanan', 'layanan']) || 'Open Trip').trim(),
      name: String(ambilField_(r, ['name', 'nama paket', 'nama_paket', 'nama']) || '').trim(),
      pax: ambilAngka_(ambilField_(r, ['pax', 'peserta'])) || 1,
      days: ambilAngka_(ambilField_(r, ['days', 'hari'])) || 1,
      margin: ambilAngka_(ambilField_(r, ['margin'])),
      discount: ambilAngka_(ambilField_(r, ['discount', 'diskon'])),
      capacity: ambilAngka_(ambilField_(r, ['capacity', 'kapasitas'])) || 7,
      items: parseJsonAman_(ambilField_(r, ['itemsjson', 'daftar item (json)', 'daftar item']), [])
    }))
    .filter(r => r.id !== '');
}

function savePackage(token, record) {
  if (!cekAuth_(token)) return responsTidakSah_();
  if (!record || !record.id) return { ok: false, message: 'Data paket tidak valid.' };

  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.PACKAGES, HEADER_PAKET);
    const nilaiBaris = [
      String(record.id).trim(),
      String(record.serviceKey || 'open-trip').trim(),
      String(record.serviceLabel || 'Open Trip').trim(),
      String(record.name || '').trim(),
      ambilAngka_(record.pax) || 1,
      ambilAngka_(record.days) || 1,
      ambilAngka_(record.margin),
      ambilAngka_(record.discount),
      ambilAngka_(record.capacity) || 7,
      JSON.stringify(record.items || [])
    ];

    const barisTerakhir = sh.getLastRow();
    let barisDitemukan = -1;
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = 0; i < daftarId.length; i++) {
        if (String(daftarId[i][0] || '').trim() === String(record.id).trim()) {
          barisDitemukan = i + 2;
          break;
        }
      }
    }

    if (barisDitemukan !== -1) {
      sh.getRange(barisDitemukan, 1, 1, HEADER_PAKET.length).setValues([nilaiBaris]);
    } else {
      sh.appendRow(nilaiBaris);
    }

    return { ok: true, packages: ambilDaftarPaket_() };
  } finally {
    kunci.releaseLock();
  }
}

function deletePackage(token, id) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.PACKAGES, HEADER_PAKET);
    const barisTerakhir = sh.getLastRow();
    if (barisTerakhir >= 2) {
      const daftarId = sh.getRange(2, 1, barisTerakhir - 1, 1).getValues();
      for (let i = daftarId.length - 1; i >= 0; i--) {
        if (String(daftarId[i][0] || '').trim().toLowerCase() === String(id || '').trim().toLowerCase()) {
          sh.deleteRow(i + 2);
          break;
        }
      }
    }
    return { ok: true, packages: ambilDaftarPaket_() };
  } finally {
    kunci.releaseLock();
  }
}

/* ==================== MASTER BIAYA (SINKRONISASI DUA ARAH) ==================== */
const HEADER_MASTER_BIAYA = ['ID', 'Nama Biaya', 'Kategori', 'Tipe Biaya', 'Basis Qty', 'Diperbarui'];

function normalisasiLabelBiaya_(label) {
  return String(label || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function cekLabelArmada_(label) {
  const s = String(label || '').trim();
  return /^AT-\d+\b/i.test(s) || /\(\s*\d+\s*unit\s*[×x]\s*\d+\s*hr\s*\)/i.test(s);
}

function ambilDaftarMasterBiaya_() {
  const baris = bacaTabelObjek_(NAMA_SHEET.MASTER_COSTS, HEADER_MASTER_BIAYA);
  return baris
    .map(r => {
      const id = String(ambilField_(r, ['id', 'kode']) || '').trim();
      const label = String(ambilField_(r, ['label', 'nama biaya', 'nama_biaya', 'nama']) || '').trim();
      const category = String(ambilField_(r, ['category', 'kategori']) || 'Biaya Tetap').trim();
      const tipeMentah = String(ambilField_(r, ['costtype', 'tipe biaya', 'tipe_biaya', 'tipe']) || 'tetap').trim().toLowerCase();
      const costType = (tipeMentah === 'variable' || tipeMentah === 'variabel') ? 'variable' : 'fixed';
      const basisMentah = String(ambilField_(r, ['basis', 'basis qty', 'basis_qty']) || 'manual').trim().toLowerCase();
      const basis = (basisMentah === 'mobil' || basisMentah === 'vehicle') ? 'vehicle'
        : (basisMentah === 'kru' || basisMentah === 'crew') ? 'crew'
        : (basisMentah === 'pax' || basisMentah === 'peserta') ? 'pax'
        : 'manual';
      return { id, label, category, costType, basis };
    })
    .filter(r => r.label !== '');
}

function addMasterCost(token, item) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const label = String((item && item.label) || '').trim();
  if (!label) return { ok: false, message: 'Nama biaya wajib diisi.' };
  if (cekLabelArmada_(label)) {
    return { ok: false, message: 'Label armada (AT-xx) tidak boleh masuk ke Master Biaya.' };
  }

  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.MASTER_COSTS, HEADER_MASTER_BIAYA);
    const dataLama = ambilDaftarMasterBiaya_();
    const norm = normalisasiLabelBiaya_(label);
    const duplikat = dataLama.find(m => normalisasiLabelBiaya_(m.label) === norm);
    if (duplikat) {
      return {
        ok: false,
        code: 'DUPLICATE',
        message: 'Nama biaya "' + label + '" sudah ada di Google Sheets.',
        masterCosts: dataLama
      };
    }

    const angkaTerbesar = dataLama.reduce((maks, m) => {
      const cocok = String(m.id || '').match(/^MC-(\d+)$/i);
      return cocok ? Math.max(maks, parseInt(cocok[1], 10)) : maks;
    }, 0);
    const idBaru = 'MC-' + String(angkaTerbesar + 1).padStart(3, '0');
    const isVariabel = (item && item.costType) === 'variable';
    const labelTipe = isVariabel ? 'Variabel' : 'Tetap';
    const category = String((item && item.category) || (isVariabel ? 'Variabel' : 'Biaya Tetap'));
    const basisMentah = String((item && item.basis) || 'manual').toLowerCase();
    const basisLabel = basisMentah === 'vehicle' ? 'Mobil' : basisMentah;
    const waktuSekarang = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyy-MM-dd HH:mm');

    sh.appendRow([idBaru, label, category, labelTipe, basisLabel, waktuSekarang]);
    return { ok: true, id: idBaru, masterCosts: ambilDaftarMasterBiaya_() };
  } finally {
    kunci.releaseLock();
  }
}

function deleteMasterCost(token, targetId, targetLabel) {
  if (!cekAuth_(token)) return responsTidakSah_();
  const idBersih = String(targetId || '').trim();
  const labelNormBersih = normalisasiLabelBiaya_(targetLabel);
  if (!idBersih && !labelNormBersih) {
    return { ok: false, message: 'ID atau nama biaya tidak valid.' };
  }

  const kunci = LockService.getScriptLock();
  kunci.waitLock(10000);
  try {
    const sh = ambilAtauBuatSheet_(NAMA_SHEET.MASTER_COSTS, HEADER_MASTER_BIAYA);
    const barisTerakhir = sh.getLastRow();
    if (barisTerakhir >= 2) {
      const data = sh.getRange(2, 1, barisTerakhir - 1, 2).getValues();
      for (let i = data.length - 1; i >= 0; i--) {
        const idBaris = String(data[i][0] || '').trim();
        const labelNormBaris = normalisasiLabelBiaya_(data[i][1]);
        if ((idBersih && idBaris === idBersih) || (labelNormBersih && labelNormBaris === labelNormBersih)) {
          sh.deleteRow(i + 2);
          break;
        }
      }
    }
    return { ok: true, masterCosts: ambilDaftarMasterBiaya_() };
  } finally {
    kunci.releaseLock();
  }
}