const through = async (data, how) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(how)).arrayBuffer());

export async function pack(d) {
  const b = await through(JSON.stringify(d), new CompressionStream('deflate-raw'));
  return btoa(String.fromCharCode(...b))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

export async function unpack(s) {
  if (s.length > 30000) throw new Error('too long');
  const b = Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
  const d = JSON.parse(new TextDecoder().decode(await through(b, new DecompressionStream('deflate-raw'))));
  if (!d?.state || typeof d.state !== 'object') throw new Error('no character');
  return d;
}
