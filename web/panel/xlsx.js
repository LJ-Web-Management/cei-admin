// Reads and writes simple .xlsx and .csv files in the browser, so contact lists never go through another service.
const enc = new TextEncoder(), dec = new TextDecoder();
const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } return (b) => { let c = -1; for (const x of b) c = t[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }; })();
export function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), d = enc.encode(text), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46)), crc = CRC(d);
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(12, 33, true); h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(14, 33, true); c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, at, true);
    parts.push(h.buffer, n, d); dir.push(c.buffer, n); at += 30 + n.length + d.length;
  }
  const size = dir.reduce((s, x) => s + x.byteLength, 0), e = new DataView(new ArrayBuffer(22)), k = Object.keys(files).length; e.setUint32(0, 0x06054b50, true); e.setUint16(8, k, true); e.setUint16(10, k, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  return new Blob([...parts, ...dir, e.buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
async function unzip(buf) {
  const v = new DataView(buf), b = new Uint8Array(buf); let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('This is not an Excel file. Save it as .xlsx or .csv and try again.');
  const out = {}; let p = v.getUint32(e + 16, true); for (let i = v.getUint16(e + 10, true); i > 0; i--) { const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), o = v.getUint32(p + 42, true), name = dec.decode(b.subarray(p + 46, p + 46 + nl)), s = o + 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true); out[name] = async () => { const raw = b.subarray(s, s + cs); return dec.decode(m ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer() : raw); }; p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  return out;
}
const x = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''), letter = (i) => (i > 25 ? letter(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
export function makeXlsx(rows, sheet = 'Sheet1') {
  const ns = 'http://schemas.openxmlformats.org/', head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', wide = rows[0].map((_, i) => Math.min(45, Math.max(...rows.slice(0, 50).map((r) => String(r[i] ?? '').length)) + 3));
  const data = rows.map((r, y) => `<row r="${y + 1}">${r.map((c, i) => (typeof c === 'number' ? `<c r="${letter(i)}${y + 1}"><v>${c}</v></c>` : `<c r="${letter(i)}${y + 1}" t="inlineStr"${y ? '' : ' s="1"'}><is><t xml:space="preserve">${x(c)}</t></is></c>`)).join('')}</row>`).join('');
  return zip({ '[Content_Types].xml': `${head}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `${head}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${head}<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${ns}officeDocument/2006/relationships"><sheets><sheet name="${x(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${head}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${ns}officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${ns}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${head}<styleSheet xmlns="${ns}spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${head}<worksheet xmlns="${ns}spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${wide.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${data}</sheetData></worksheet>` });
}
export function parseCsv(t) {
  t = t.replace(/^\ufeff/, ''); const first = t.split('\n')[0], sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0], rows = []; let row = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"' && !c) q = true; else if (ch === sep) { row.push(c); c = ''; } else if (ch === '\n') { row.push(c.replace(/\r$/, '')); rows.push(row); row = []; c = ''; } else c += ch; } if (c || row.length) { row.push(c); rows.push(row); } return rows;
}
export const makeCsv = (rows) => '\ufeff' + rows.map((r) => r.map((v) => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v) && !/^-?\d/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
async function parseXlsx(buf) {
  const z = await unzip(buf), P = async (n) => { const f = z[n]; return f ? new DOMParser().parseFromString(await f(), 'application/xml') : null; }, tags = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  const wb = await P('xl/workbook.xml'), rels = await P('xl/_rels/workbook.xml.rels'); if (!wb) throw new Error('This is not an Excel file. Save it as .xlsx or .csv and try again.');
  const sheet = tags(wb, 'sheet')[0], rid = sheet.getAttribute('r:id'), target = tags(rels, 'Relationship').find((r) => r.getAttribute('Id') === rid)?.getAttribute('Target') || 'worksheets/sheet1.xml', doc = await P(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  const ss = await P('xl/sharedStrings.xml'), strings = ss ? tags(ss, 'si').map((s) => tags(s, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('')) : [];
  return tags(doc, 'row').map((r) => { const out = []; for (const c of tags(r, 'c')) { const ref = (c.getAttribute('r') || '').replace(/\d/g, ''), i = ref ? [...ref].reduce((s, l) => s * 26 + l.charCodeAt(0) - 64, 0) - 1 : out.length, t = c.getAttribute('t'), v = tags(c, 'v')[0]?.textContent ?? ''; out[i] = t === 's' ? strings[v] : t === 'inlineStr' ? tags(c, 't').map((y) => y.textContent).join('') : t === 'b' ? v === '1' : v !== '' && !t ? Number(v) : v; } return Array.from(out, (v) => v ?? ''); });
}
// The first row names the columns; every other row becomes { column: value }.
export async function readSheet(file) {
  const rows = /\.(csv|tsv|txt)$/i.test(file.name) ? parseCsv(await file.text()) : await parseXlsx(await file.arrayBuffer()), i = rows.findIndex((r) => r.some((c) => String(c).trim())); if (i < 0) throw new Error('The file is empty.');
  const names = rows[i].map((c) => String(c).trim()); return { columns: names.filter(Boolean), rows: rows.slice(i + 1).filter((r) => r.some((c) => String(c ?? '').trim())).map((r) => Object.fromEntries(names.map((c, k) => [c, r[k]]).filter(([c]) => c))) };
}
// The CSV files in a download from Google or Bing, which come alone or in a zip. Each is a list of rows, the first with the names.
export async function readTables(file) {
  const texts = []; if (/\.zip$/i.test(file.name)) { let z; try { z = await unzip(await file.arrayBuffer()); } catch { throw new Error('That zip file could not be read.'); } for (const [n, read] of Object.entries(z)) if (/\.csv$/i.test(n)) texts.push(await read()); } else texts.push(await file.text());
  return texts.map((t) => parseCsv(t).filter((r) => r.some((c) => c.trim())));
}
