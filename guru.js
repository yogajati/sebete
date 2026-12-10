let exId = null, exams = {}, keys = {}, qs = [], rows = [], unsub;
const $ = id => document.getElementById(id);
const show = v => ['login', 'app'].forEach(k => $('v-' + k).classList.toggle('hide', k !== v));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const exRef = () => db.collection('exams').doc(exId);
const btn = (t, c, f) => { const b = document.createElement('button'); b.textContent = t; b.className = c; b.onclick = f; return b; };

auth.onAuthStateChanged(async u => {
  if (!u) return show('login');
  const t = await db.collection('teachers').doc(u.email).get().catch(() => null);
  if (!t || !t.exists) { await auth.signOut(); return alert('Akun ini belum terdaftar sebagai guru.'); }
  $('who').textContent = u.displayName + ' (' + u.email + ')';
  show('app'); loadExams();
});

async function loadExams(sel) {
  const s = await db.collection('exams').orderBy('title').get(), x = $('exSel');
  exams = {}; x.innerHTML = '';
  x.add(new Option('— Ujian baru —', ''));
  s.forEach(d => { exams[d.id] = d.data(); x.add(new Option(d.data().title, d.id)); });
  x.value = sel || ''; pick(x.value);
}
function pick(id) {
  exId = id || null;
  const e = exams[id] || { title: '', durationMin: 60, maxWarnings: 2, allowMulti: false, active: false };
  $('fTitle').value = e.title; $('fDur').value = e.durationMin; $('fWarn').value = e.maxWarnings;
  $('fMulti').checked = !!e.allowMulti; $('fActive').checked = !!e.active;
  $('sec').classList.toggle('hide', !exId);
  unsub && unsub(); rows = []; qs = []; keys = {};
  if (exId) { loadQs(); watch(); }
}
async function saveExam() {
  const data = { title: $('fTitle').value.trim(), durationMin: +$('fDur').value, maxWarnings: +$('fWarn').value,
    allowMulti: $('fMulti').checked, active: $('fActive').checked };
  if (!data.title || !(data.durationMin > 0) || data.maxWarnings < 0) return alert('Judul, durasi, dan maks. peringatan harus valid.');
  if (exId) await exRef().update(data); else exId = (await db.collection('exams').add(data)).id;
  loadExams(exId);
}

async function loadQs() {
  const [a, k] = await Promise.all([exRef().collection('questions').orderBy('idx').get(), exRef().collection('private').doc('keys').get()]);
  keys = k.exists ? k.data().map : {};
  qs = a.docs.map(d => ({ id: d.id, ...d.data(), answer: keys[d.data().idx] }));
  renderQs(); drawMon();
}
// Menulis ulang seluruh soal (nomor urut = idx) + kunci jawaban di dokumen terpisah yang hanya bisa dibaca guru
async function saveAll(list) {
  if (rows.some(r => r.status === 'ongoing') && !confirm('Ada siswa yang sedang mengerjakan. Mengubah soal dapat merusak jawaban mereka. Lanjutkan?')) return;
  if (list.length > 200) return alert('Maksimal 200 soal per ujian.');
  const col = exRef().collection('questions'), b = db.batch(), map = {};
  qs.forEach(q => b.delete(col.doc(q.id)));
  list.forEach((q, i) => { map[i] = q.answer; b.set(col.doc(String(i).padStart(4, '0')), { idx: i, text: q.text, options: q.options, img: q.img || '' }); });
  b.set(exRef().collection('private').doc('keys'), { map });
  await b.commit(); await loadQs();
}
$('aikf').onchange = async e => { if (e.target.files[0]) $('aik').value = await e.target.files[0].text(); };
async function imp(replace) {
  const p = parseAiken($('aik').value);
  if (!p.length) return alert('Tidak ada soal valid yang terbaca. Periksa format Aiken (opsi A., B., ... dan baris ANSWER:).');
  if (replace && !confirm('Semua soal lama akan diganti. Lanjutkan?')) return;
  await saveAll(replace ? p : [...qs, ...p]);
  $('aik').value = ''; $('aikf').value = ''; alert(p.length + ' soal diimpor.');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
}
function exp() { if (qs.length) download((exams[exId].title || 'soal') + '.txt', toAiken(qs), 'text/plain;charset=utf-8'); }

function renderQs() {
  const box = $('ql'); box.innerHTML = '<p><b>' + qs.length + ' soal</b></p>';
  qs.forEach((q, i) => {
    const d = document.createElement('div'); d.className = 'card';
    const t = document.createElement('div'); t.className = 'q';
    t.textContent = (i + 1) + '. ' + q.text + '\n' + q.options.map((o, k) => 'ABCDE'[k] + '. ' + o).join('\n') + '\nKunci: ' + (q.answer || '?');
    d.appendChild(t);
    if (q.img) { const im = new Image(); im.src = q.img; im.style.maxWidth = '240px'; d.appendChild(im); }
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; f.hidden = true;
    f.onchange = async () => {
      if (!f.files[0]) return;
      await exRef().collection('questions').doc(q.id).update({ img: await imgToData(f.files[0]) }); loadQs();
    };
    d.appendChild(f);
    d.appendChild(btn(q.img ? 'Ganti gambar' : 'Tambah gambar', 'g', () => f.click()));
    if (q.img) d.appendChild(btn('Hapus gambar', 'g', async () => { await exRef().collection('questions').doc(q.id).update({ img: '' }); loadQs(); }));
    d.appendChild(btn('Hapus soal', 'r', () => { if (confirm('Hapus soal ' + (i + 1) + '?')) saveAll(qs.filter((_, j) => j !== i)); }));
    box.appendChild(d);
  });
  renderMath(box);
}

function watch() {
  unsub = db.collection('attempts').where('examId', '==', exId).onSnapshot(s => {
    rows = s.docs.map(d => ({ id: d.id, ...d.data() })); drawMon();
  }, e => alert('Gagal memuat monitoring: ' + e.message));
}
const ms = t => (t && t.toMillis ? t.toMillis() : 0);
function stat(r) {
  const correct = Object.entries(r.answers || {}).filter(([i, l]) => keys[i] === l).length;
  return { correct, score: r.total ? Math.round(correct / r.total * 1000) / 10 : 0 };
}
function status(r) {
  if (r.status === 'submitted') return 'Selesai';
  return Date.now() - ms(r.lastSeen) > 90000 ? 'Terputus?' : 'Mengerjakan';
}
function drawMon() {
  const t = $('mon');
  if (!rows.length) { t.innerHTML = '<tr><td>Belum ada siswa yang memulai.</td></tr>'; return; }
  let h = '<tr><th>Nama</th><th>Email</th><th>Status</th><th>Progres</th><th>Benar</th><th>Nilai</th><th>Pelanggaran</th><th>Keterangan kirim</th><th>Aksi</th></tr>';
  rows.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '')).forEach(r => {
    const s = stat(r);
    h += `<tr><td>${esc(r.name)}</td><td>${esc(r.email)}</td><td>${status(r)}</td><td>${r.answered || 0}/${r.total}</td>` +
      `<td>${s.correct}</td><td><b>${s.score}</b></td><td class="${r.violations ? 'bad' : ''}" title="${esc((r.log || []).join('\n'))}">${r.violations || 0}</td>` +
      `<td>${esc(r.submitReason || '')}</td><td>` +
      (r.status === 'ongoing' ? `<button class="g" onclick="forceSubmit('${r.id}')">Kumpulkan</button>` : '') +
      `<button class="r" onclick="resetAtt('${r.id}')">Reset</button></td></tr>`;
  });
  t.innerHTML = h;
}
setInterval(drawMon, 15000);
async function forceSubmit(id) {
  if (confirm('Kumpulkan paksa jawaban siswa ini?'))
    await db.collection('attempts').doc(id).update({ status: 'submitted', submitReason: 'Dikumpulkan guru', submittedAt: TS() });
}
async function resetAtt(id) {
  if (confirm('Hapus percobaan siswa ini? Siswa dapat memulai ujian dari awal dan jawaban sebelumnya hilang.'))
    await db.collection('attempts').doc(id).delete();
}
function csv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['Nama', 'Email', 'Status', 'Terjawab', 'Total', 'Benar', 'Nilai', 'Pelanggaran', 'Keterangan kirim', 'Waktu kirim'].map(q).join(',')];
  rows.forEach(r => {
    const s = stat(r), w = ms(r.submittedAt);
    lines.push([r.name, r.email, status(r), r.answered || 0, r.total, s.correct, s.score, r.violations || 0, r.submitReason || '',
      w ? new Date(w).toLocaleString('id-ID') : ''].map(q).join(','));
  });
  download('hasil-' + (exams[exId].title || 'ujian') + '.csv', '\ufeff' + lines.join('\n'), 'text/csv;charset=utf-8');
}
