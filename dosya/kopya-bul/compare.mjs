// Only read equal-sized candidates. Stop reading a group as soon as all
// its files differ, keeping memory bounded even when comparing large videos.
export async function duplicateGroups(files, signal, report) {
  const chunkSize = 1024 * 1024;
  const sizes = new Map();
  for (const file of files) {
    if (!sizes.has(file.size)) sizes.set(file.size, []);
    sizes.get(file.size).push(file);
  }
  const candidates = [...sizes.values()].filter(group => group.length > 1);
  const total = candidates.reduce((sum, group) => sum + group.length * group[0].size, 0);
  const matches = [];
  let resolved = 0;
  for (const group of candidates) {
    const size = group[0].size;
    let partitions = [group];
    for (let start = 0; start < size && partitions.length; start += chunkSize) {
      const end = Math.min(start + chunkSize, size);
      const next = [];
      for (const members of partitions) {
        const hashes = new Map();
        for (const file of members) {
          signal.throwIfAborted();
          const bytes = await file.slice(start, end).arrayBuffer();
          signal.throwIfAborted();
          const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
          signal.throwIfAborted();
          const key = digest.join(",");
          if (!hashes.has(key)) hashes.set(key, []);
          hashes.get(key).push(file);
          resolved += end - start;
        }
        for (const bucket of hashes.values()) {
          if (bucket.length > 1) next.push(bucket);
          else resolved += size - end;
        }
        report(resolved / total);
      }
      partitions = next;
    }
    matches.push(...partitions);
  }
  signal.throwIfAborted();
  return matches;
}
