export function parseRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "").trim();
  if (!text) return [];
  if (text.length > 80000) throw new Error("Use a CSV smaller than 80 KB.");
  const sep = text.split(/\r?\n/, 1)[0].includes("\t") ? "\t" : ",";
  let quoted = false, cell = "";
  let row: string[] = [];
  const rows: string[][] = [];
  function flush() {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = []; cell = "";
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (!quoted && (ch === "\n" || ch === "\r")) { if (ch === "\r" && text[i+1] === "\n") i++; flush(); }
    else cell += ch;
  }
  if (quoted) throw new Error("A quoted value is missing its closing quote.");
  flush(); return rows;
}
