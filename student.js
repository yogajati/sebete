let user, ex, exId, qs = [], ref, ans = {}, flags = new Set(), viol = 0, cur = 0, running = false,
  deadline = 0, lastV = 0, w10 = 0, w5 = 0, tick, hb, fsOn = false, bound = false;
const $ = id => document.getElementById(id);
const show = v => ['login', 'list', 'exam', 'done'].forEach(k => $('v-' + k).classList.toggle('hide', k !== v));
function modal(t, cb) {
  $('mtxt').textContent = t; $('modal').classList.remove('hide');
  $('mok').onclick = () => { $('modal').classList.add('hide'); cb && cb(); };
}
const clock = () => new Date().toLocaleTimeString('id-ID');

auth.onAuthStateChanged(u => {
  user = u;
  if (!u) return show('login');
  if (running) return;
  $('who').textContent = u.displayName + ' (' + u.email + ')';
  show('list'); loadExams();
});

async function loadExams() {
  const s = await db.collection('exams').where('active', '==', true).get(), box = $('exams');
  box.innerHTML = '';
  if (s.empty) box.textContent = 'Belum ada ujian yang dibuka.';
  s.forEach(d => {
    const e = d.data(), b = document.createElement('button');
    b.textContent = e.title + ' (' + e.durationMin + ' menit)';
    b.onclick = () => start(d.id, e, b);
    box.appendChild(b);
  });
}

async function start(id, e, btn) {
  btn.disabled = true;
  // Harus dipanggil langsung dari klik (syarat browser untuk layar penuh)
  const fs = document.documentElement.requestFullscreen
    ? document.documentElement.requestFullscreen().then(() => true, () => false) : Promise.resolve(false);
  const fail = m => { if (document.fullscreenElement) document.exitFullscreen(); btn.disabled = false; modal(m); };
  try {
    fsOn = await fs;
    const snap = await db.collection('exams').doc(id).collection('questions').orderBy('idx').get();
    qs = snap.docs.map(d => d.data());
    if (!qs.length) return fail('Soal belum tersedia.');
    const sid = sessionStorage.sid || (sessionStorage.sid = crypto.randomUUID());
    const rid = sessionStorage['att_' + id] || (e.allowMulti ? id + '_' + user.uid + '_' + Date.now() : id + '_' + user.uid);
    ref = db.collection('attempts').doc(rid);
    const r = await db.runTransaction(async t => {
      const s = await t.get(ref);
      if (s.exists) {
        const d = s.data();
        if (d.status !== 'ongoing') return { err: 'Anda sudah mengerjakan ujian ini.' };
        if (d.sid !== sid) return { err: 'Akun ini sudah dipakai mengerjakan ujian di perangkat/tab lain.' };
        return { d, resume: true };
      }
      const d = {
        uid: user.uid, name: user.displayName || user.email, email: user.email, examId: id, sid,
        status: 'ongoing', answers: {}, flags: [], violations: 0, answered: 0, total: qs.length, log: [],
        deadline: firebase.firestore.Timestamp.fromMillis(Date.now() + e.durationMin * 60000),
        startedAt: TS(), lastSeen: TS()
      };
      t.set(ref, d); return { d };
    });
    if (r.err) return fail(r.err);
    ex = e; exId = id; sessionStorage['att_' + id] = rid;
    ans = r.d.answers || {}; flags = new Set(r.d.flags || []); viol = r.d.violations || 0;
    deadline = r.d.deadline.toMillis(); cur = 0; w10 = w5 = 0; lastV = Date.now(); running = true;
    if (r.resume) {
      viol++;
      await ref.update({ violations: viol, log: firebase.firestore.FieldValue.arrayUnion(clock() + ' – Halaman dimuat ulang') });
      if (viol > ex.maxWarnings) return submit(true, 'Melebihi batas peringatan');
    }
    $('etitle').textContent = ex.title; show('exam'); render(); startTimers(); bind();
    if (!fsOn) modal('Perangkat/browser ini tidak mendukung layar penuh. Pindah tab/jendela tetap dicatat sebagai pelanggaran.');
    if (r.resume) modal('PERINGATAN ' + viol + ' dari ' + ex.maxWarnings + ': halaman dimuat ulang. Tetap di halaman ujian.');
  } catch (err) { fail('Gagal memulai: ' + err.message); }
}

function render() {
  const q = qs[cur];
  $('qno').textContent = 'Soal ' + (cur + 1) + ' / ' + qs.length;
  const qt = $('qtext'); qt.textContent = q.text;
  if (q.img) { const i = new Image(); i.src = q.img; qt.appendChild(i); }
  const o = $('opts'); o.innerHTML = '';
  q.options.forEach((t, k) => {
    const L = 'ABCDE'[k], b = document.createElement('button');
    b.className = 'opt' + (ans[cur] === L ? ' s' : ''); b.textContent = L + '. ' + t;
    b.onclick = () => pick(L); o.appendChild(b);
  });
  $('flagbtn').textContent = flags.has(cur) ? 'Batalkan ragu-ragu' : 'Tandai ragu-ragu';
  nav(); renderMath($('v-exam'));
}
function nav() {
  const n = $('nav'); n.innerHTML = '';
  qs.forEach((_, i) => {
    const b = document.createElement('button');
    b.textContent = i + 1; b.className = (ans[i] ? 'a ' : '') + (flags.has(i) ? 'f ' : '') + (i === cur ? 'c' : '');
    b.onclick = () => { cur = i; render(); }; n.appendChild(b);
  });
  $('prog').textContent = Object.keys(ans).length + '/' + qs.length + ' terjawab';
}
const go = d => { cur = Math.min(qs.length - 1, Math.max(0, cur + d)); render(); };
function pick(L) {
  ans[cur] = L; render();
  ref.update({ ['answers.' + cur]: L, answered: Object.keys(ans).length, lastSeen: TS() }).catch(() => { });
}
function toggleFlag() {
  flags.has(cur) ? flags.delete(cur) : flags.add(cur); render();
  ref.update({ flags: [...flags] }).catch(() => { });
}

function startTimers() {
  tick = setInterval(() => {
    const l = Math.max(0, deadline - Date.now()), s = Math.ceil(l / 1000), T = $('timer');
    T.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    T.classList.toggle('w', s <= 300);
    if (s <= 600 && !w10) { w10 = 1; if (s > 300) modal('Sisa waktu 10 menit.'); }
    if (s <= 300 && !w5) { w5 = 1; modal('Sisa waktu 5 menit!'); }
    if (l <= 0) submit(true, 'Waktu habis');
  }, 1000);
  hb = setInterval(() => ref.update({ lastSeen: TS() }).catch(() => { }), 30000);
}

function violation(why) {
  if (!running || Date.now() - lastV < 1500) return;
  lastV = Date.now(); viol++;
  ref.update({ violations: viol, log: firebase.firestore.FieldValue.arrayUnion(clock() + ' – ' + why) }).catch(() => { });
  if (viol > ex.maxWarnings) return submit(true, 'Melebihi batas peringatan');
  modal('PERINGATAN ' + viol + ' dari ' + ex.maxWarnings + ': ' + why + '. Pelanggaran berikutnya setelah batas ini akan mengirim jawaban Anda secara otomatis.',
    () => { if (fsOn && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => { }); });
}
function bind() {
  if (bound) return; bound = true;
  document.addEventListener('visibilitychange', () => document.hidden && violation('Berpindah tab/aplikasi'));
  window.addEventListener('blur', () => violation('Jendela kehilangan fokus'));
  document.addEventListener('fullscreenchange', () => fsOn && !document.fullscreenElement && violation('Keluar dari layar penuh'));
  ['contextmenu', 'copy', 'cut', 'paste'].forEach(ev => document.addEventListener(ev, e => running && e.preventDefault()));
  window.addEventListener('beforeunload', e => { if (running) { e.preventDefault(); e.returnValue = ''; } });
}

async function submit(auto, why) {
  if (!running) return;
  if (!auto) {
    const n = qs.length - Object.keys(ans).length;
    if (n > 0) {
      cur = qs.findIndex((_, i) => !ans[i]); render();
      return modal('Belum semua soal dijawab. Masih ada ' + n + ' soal yang kosong.');
    }
    if (!confirm('Kirim jawaban sekarang? Jawaban tidak dapat diubah.')) return;
  }
  running = false; clearInterval(tick); clearInterval(hb);
  try {
    await ref.update({ status: 'submitted', submitReason: auto ? why : 'Dikirim siswa', submittedAt: TS() });
  } catch (e) {
    running = true;
    if (auto) setTimeout(() => submit(true, why), 3000);
    return auto ? null : modal('Gagal mengirim. Periksa koneksi lalu coba lagi.');
  }
  sessionStorage.removeItem('att_' + exId);
  if (document.fullscreenElement) document.exitFullscreen();
  $('doneMsg').textContent = auto ? 'Jawaban Anda dikirim otomatis (' + why + ').' : 'Terima kasih, jawaban Anda sudah tersimpan.';
  show('done');
}
