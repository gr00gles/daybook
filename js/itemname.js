// What an item is, in a few words, from its long Amazon name: "Suplevel 30 Amp Fused AC
// Disconnect Box, Outdoor…" is a "Fused AC Disconnect Box". Rules of thumb, worked out here with
// nothing sent anywhere.

const MOST = 4; // words kept: the thing itself comes last ("Sediment & Carbon Water Filter")
// Where a name moves on from what the thing is: who it's for, what comes with it, how it's sold.
const TAIL = /\s(?:for|with|w\/|compatible|fits|replacement for|gift set|gift box|set of|pack of|value pack)(?=\s|$).*$/i;
const UNITS = /^(?:amps?|microns?|inch(?:es)?|oz|ounces?|packs?|count|ct|pcs?|pieces?|volts?|watts?|lbs?|pounds?|feet|ft|gallons?|quarts?|liters?|ml|mm|cm|gauge)\.?$/i;
const FLUFF = /\b(?:whole house|usa made|made in usa|premium|upgraded|new|original|professional|genuine)\b/gi;

// One stretch of the name with the sizes, counts, model numbers and sales words taken out.
function thing(part) {
  const words = part
    .replace(TAIL, '')
    .replace(FLUFF, ' ')
    .split(/\s+/)
    // Anything with a digit is a size, a count or a model number.
    .filter((w) => w && !/\d/.test(w) && !UNITS.test(w))
    .slice(-MOST);
  while (words.length && !/[a-z]/i.test(words[0])) words.shift();
  while (words.length && /^(?:&|and|-|\+|x)$/i.test(words.at(-1))) words.pop();
  return words.join(' ');
}

// `brand` is the start of the name to leave off. A name with nothing but its brand keeps that.
export function itemName(name, brand = '') {
  const rest = name.startsWith(brand) ? name.slice(brand.length) : name;
  // The first stretch that says something: before a bar, comma, bracket or dash.
  for (const part of rest.split(/[|,([\]):;]|\s[-–—]\s/)) {
    const said = thing(part.trim());
    if (said) return said;
  }
  return brand || name;
}

// A box's title: its items by name, up to two, the rest counted.
export function boxName(names) {
  const kinds = [...new Set(names)];
  if (kinds.length === 1) return names.length > 1 ? `${kinds[0]}, ${names.length} items` : kinds[0];
  return `${kinds.slice(0, 2).join(', ')}${kinds.length > 2 ? ` and ${kinds.length - 2} more` : ''}`;
}
