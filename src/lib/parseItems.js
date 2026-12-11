// Turn a pasted list (e.g. from the Claude app) into { name, quantity, notes } items.
// Handles: "2x tent", "2 x tent", "tent x2", "Tent (2)", "3 lanterns", "Qty: 2",
// bullets / numbered lists / checkboxes / **bold**, and notes after " - " or in (parens).

const clampQty = (n) => Math.min(9999, Math.max(1, parseInt(n, 10) || 1));

function parseLine(raw) {
  let line = raw
    .replace(/\*\*|__/g, '')                         // markdown bold
    .replace(/^\s*(?:[-*•·▪◦]\s+|\d+[.)]\s+)/, '')    // bullet or "1." / "1)"
    .replace(/^\s*\[[ xX]?\]\s*/, '')                // checkbox
    .trim();
  if (!line) return null;
  if (/:$/.test(line)) return null;                  // header like "Items in the tote:"

  // Split notes off at a spaced dash: "Tent - blue, REI" (keeps "2-person tent" intact)
  let notes = null;
  const dash = line.match(/^(.*?)\s+[—–-]\s+(.+)$/);
  if (dash) { line = dash[1].trim(); notes = dash[2].trim(); }

  let quantity = 1;
  let m;
  if ((m = line.match(/^(\d+)\s*[x×]\s+(.+)$/i))) { quantity = clampQty(m[1]); line = m[2]; }
  else if ((m = line.match(/^(.+?)\s*[x×]\s*(\d+)$/i))) { quantity = clampQty(m[2]); line = m[1]; }
  else if ((m = line.match(/^(.+?)\s*\((?:qty:?\s*|x\s*)?(\d+)\)$/i))) { quantity = clampQty(m[2]); line = m[1]; }
  else if ((m = line.match(/^(.+?)[,;]?\s*qty:?\s*(\d+)$/i))) { quantity = clampQty(m[2]); line = m[1]; }
  else if ((m = line.match(/^(\d+)\s+(.+)$/))) { quantity = clampQty(m[1]); line = m[2]; }

  // A trailing non-numeric "(...)" becomes notes: "Tent (blue, REI)"
  if ((m = line.match(/^(.+?)\s*\(([^)]*)\)$/))) {
    line = m[1];
    notes = notes ? `${m[2].trim()}; ${notes}` : m[2].trim();
  }

  const name = line.replace(/[.,;:]+$/, '').trim().slice(0, 200);
  if (!name) return null;
  return { name, quantity, notes: notes ? notes.slice(0, 1000) : null };
}

export function parseItemList(text) {
  let lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  // A single comma-separated line: "tent, 2 sleeping bags, lantern"
  // (only commas outside parentheses, and not when the line has " - " notes)
  if (lines.length === 1 && !/\s[—–-]\s/.test(lines[0]) && /,(?![^(]*\))/.test(lines[0])) {
    lines = lines[0].split(/,(?![^(]*\))/).map(s => s.trim()).filter(Boolean);
  }
  return lines.map(parseLine).filter(Boolean);
}
