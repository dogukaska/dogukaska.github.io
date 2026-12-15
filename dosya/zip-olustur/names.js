const encoder = new TextEncoder();

function clean(raw) {
  const base = raw.split(/[\\/]/).at(-1)
    .replace(/[\u0000-\u001f\u007f-\u009f:*?"<>|]/gu, "_").trim().replace(/[. ]+$/, "");
  if (!base) return "dosya";
  return /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(base) ? "_" + base : base;
}

// Keep the final path component extractable on filesystems with a 255-byte limit.
function fit(name, suffix = "") {
  const dot = name.search(/(?:\.tar\.(?:gz|xz|bz2|zst|br)|\.[^.]+)$/i);
  const extension = dot > 0 && encoder.encode(name.slice(dot)).length <= 200 ? name.slice(dot) : "";
  const stem = name.slice(0, name.length - extension.length);
  if (encoder.encode(name + suffix).length <= 255) return stem + suffix + extension;
  let remaining = 255 - encoder.encode(suffix + extension).length;
  let result = "";
  for (const char of stem) {
    remaining -= encoder.encode(char).length;
    if (remaining < 0) break;
    result += char;
  }
  return (result.replace(/[. ]+$/, "") || "dosya") + suffix + extension;
}

const key = name => name.normalize("NFC").toLowerCase();

export function entryNames(names) {
  const plain = names.map(name => fit(clean(name)));
  const occupied = new Set(plain.map(key));
  const seen = new Set();
  const nextOrdinal = new Map();
  return plain.map(name => {
    const match = key(name);
    if (!seen.has(match)) {
      seen.add(match);
      return name;
    }
    let ordinal = nextOrdinal.get(match) ?? 2;
    let alternate;
    do {
      alternate = fit(name, " (" + ordinal++ + ")");
    } while (occupied.has(key(alternate)));
    nextOrdinal.set(match, ordinal);
    occupied.add(key(alternate));
    return alternate;
  });
}

export function archiveName(raw) {
  return fit(clean(raw.trim().replace(/\.zip$/i, "") || "dosyalar") + ".zip");
}

export function fitsClassicZip(files, names) {
  // The archive stores media unchanged and permits deflate to expand on text inputs.
  // Leave room for the entry headers, UTF-8 path fields and compression overhead.
  if (files.length >= 65_535) return false;
  return files.reduce((total, file, index) => {
    const pathBytes = encoder.encode(names[index]).length;
    return total + file.size + Math.ceil(file.size / 1024) * 16 + pathBytes * 4 + 96;
  }, 22) < 0xffffffff;
}
