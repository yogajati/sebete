// Format Aiken: soal (boleh multi-baris, boleh LaTeX), opsi "A. ...", lalu "ANSWER: X"; antar soal dipisah baris kosong.
function parseAiken(txt) {
  const out = [];
  txt.replace(/\r/g, '').split(/\n\s*\n/).forEach(block => {
    const q = [], o = []; let a = null;
    for (const l of block.trim().split('\n')) {
      const an = l.match(/^ANSWER:\s*([A-Ea-e])\s*$/i), op = l.match(/^([A-Ea-e])[.)]\s*(.*)$/);
      if (an) a = an[1].toUpperCase();
      else if (op) o.push(op[2]);
      else if (!o.length) q.push(l);
    }
    if (q.length && o.length >= 2 && a && 'ABCDE'.indexOf(a) < o.length)
      out.push({ text: q.join('\n').trim(), options: o, answer: a, img: '' });
  });
  return out;
}
function toAiken(qs) {
  return qs.map(q => q.text + '\n' + q.options.map((t, k) => 'ABCDE'[k] + '. ' + t).join('\n') + '\nANSWER: ' + q.answer).join('\n\n') + '\n';
}
// Gambar diperkecil (maks 800px) dan disimpan sebagai data URL di dokumen soal (tanpa Firebase Storage)
function imgToData(file, max = 800) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => {
      const s = Math.min(1, max / Math.max(i.width, i.height)), c = document.createElement('canvas');
      c.width = Math.round(i.width * s); c.height = Math.round(i.height * s);
      c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
      res(c.toDataURL('image/jpeg', 0.75));
    };
    i.onerror = rej;
    i.src = URL.createObjectURL(file);
  });
}
function renderMath(el) {
  if (window.renderMathInElement) renderMathInElement(el, {
    delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true },
      { left: '\\(', right: '\\)', display: false }, { left: '$', right: '$', display: false }],
    throwOnError: false
  });
}
