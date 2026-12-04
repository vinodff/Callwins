function delimiter(text: string) {
  let quoted=false;
  for (const ch of text) {
    if (ch==='"') quoted=!quoted;
    else if (!quoted && (ch==="\r" || ch==="\n")) break;
    else if (!quoted && ch==="\t") return "\t";
  }
  return ",";
}

export function parseRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, "");
  if (!text.trim()) return [];
  if (text.length > 80000) throw new Error("Use a CSV smaller than 80 KB.");
  const sep=delimiter(text.replace(/^(?:[ \t]*(?:\r\n|\r|\n))+/, ""));
  let mode:"plain"|"quoted"|"closed"="plain";
  let cell="",line=1;
  let row: string[] = [];
  const rows: string[][] = [];
  function field() {
    row.push(cell.trim());
    cell="";
    mode="plain";
  }
  function flush() {
    field();
    if (row.some(Boolean)) rows.push(row);
    row=[];
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (mode==="quoted") {
      if (ch==='"') {
        if (text[i+1]==='"') {cell+='"';i++;}
        else mode="closed";
      } else {
        cell+=ch;
        if (ch==="\n" || (ch==="\r" && text[i+1]!=="\n")) line++;
      }
    } else if (ch===sep) {
      field();
    } else if (ch==="\n" || ch==="\r") {
      if (ch==="\r" && text[i+1]==="\n") i++;
      flush();
      line++;
    } else if (ch==='"' && mode==="plain" && !cell.trim()) {
      cell="";
      mode="quoted";
    } else if (ch==='"' || (mode==="closed" && ch.trim())) {
      throw new Error("Check the quotation marks on line " + line + ".");
    } else if (mode==="plain") {
      cell+=ch;
    }
  }
  if (mode==="quoted") throw new Error("A quoted value is missing its closing quote.");
  flush(); return rows;
}
