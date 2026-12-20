export type PassSheet = { event: string; church: string; name: string; hint: string; codeLabel: string; code: string; facts: [label: string, value: string][]; squares: boolean[][] };

const PAGE = { w: 298, h: 420 };
const INK = '0.067 0.067 0.067';
const YELLOW = '0.969 0.894 0.302';
const CP1252: Record<string, number> = { '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '–': 0x96, '—': 0x97, '…': 0x85 };

const encode = (text: string) => [...text].map((c) => {
  const at = CP1252[c] ?? c.charCodeAt(0);
  const byte = at < 256 ? String.fromCharCode(at) : '?';
  return /[\\()]/.test(byte) ? `\\${byte}` : byte;
}).join('');

const box = (color: string, x: number, y: number, w: number, h: number) => `${color} rg ${x} ${PAGE.h - y - h} ${w} ${h} re f`;
const frame = (x: number, y: number, w: number, h: number) => `${INK} RG 2 w ${x} ${PAGE.h - y - h} ${w} ${h} re S`;
const write = (text: string, x: number, y: number, size: number, bold = false, width = 0) => {
  const fitted = width ? Math.min(size, width / (text.length * 0.56)) : size;
  return `BT ${INK} rg /${bold ? 'B' : 'R'} ${fitted.toFixed(2)} Tf ${x} ${PAGE.h - y} Td (${encode(text)}) Tj ET`;
};

export function passPdf(pass: PassSheet): Blob {
  const x = 24;
  const w = 244;
  const ops = [box(INK, x + 6, 30, w, 366), box('1 1 1', x, 24, w, 366), box(YELLOW, x, 24, w, 62), frame(x, 24, w, 366), frame(x, 24, w, 62)];
  ops.push(write(pass.name, x + 14, 54, 20, true, w - 28), write(pass.hint, x + 14, 72, 10, false, w - 28));

  const side = 168;
  const cell = side / pass.squares.length;
  const left = (PAGE.w - side) / 2 - 3;
  const squares = pass.squares.flatMap((line, row) => line.map((dark, col) => (dark ? `${(left + col * cell).toFixed(3)} ${(PAGE.h - 102 - (row + 1) * cell).toFixed(3)} ${cell.toFixed(3)} ${cell.toFixed(3)} re` : ''))).filter(Boolean);
  ops.push(`${INK} rg ${squares.join(' ')} f`);

  ops.push(write(pass.codeLabel, left, 286, 9));
  [...pass.code].forEach((letter, i) => ops.push(frame(left + i * 34.5, 292, 30, 30), write(letter, left + i * 34.5 + 8.5, 314, 19, true)));

  ops.push(box(INK, x, 334, w, 2));
  pass.facts.forEach(([label, value], i) => ops.push(write(label, x + 14 + i * 150, 349, 8), write(value, x + 14 + i * 150, 361, 10, true, i ? 70 : 140)));
  ops.push(write(`${pass.event}. ${pass.church}`, x + 14, 380, 8, false, w - 28));

  const stream = ops.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.w} ${PAGE.h}] /Contents 4 0 R /Resources << /Font << /R 5 0 R /B 6 0 R >> >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];
  let file = '%PDF-1.4\n';
  const starts = objects.map((object, i) => { const at = file.length; file += `${i + 1} 0 obj\n${object}\nendobj\n`; return at; });
  const table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF`;
  return new Blob([Uint8Array.from(file, (c) => c.charCodeAt(0))], { type: 'application/pdf' });
}
