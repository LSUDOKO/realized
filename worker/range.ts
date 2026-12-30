/**
 * Cloudflare's file server answers every request with the whole file. Safari
 * plays a video only from a server that sends the part it asked for.
 */
export async function part(file: Response, range: string): Promise<Response> {
  const asked = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  // Several ranges at once, or no numbers: the whole file is a valid answer.
  if (!file.ok || !asked || (!asked[1] && !asked[2])) return file;
  // ponytail: holds the file in memory, so keep this to files of a few MB.
  const bytes = await file.arrayBuffer();
  const size = bytes.byteLength;
  const start = asked[1]
    ? Number(asked[1])
    : Math.max(0, size - Number(asked[2]));
  const end =
    asked[1] && asked[2] ? Math.min(Number(asked[2]), size - 1) : size - 1;
  const headers = new Headers(file.headers);
  headers.set("Accept-Ranges", "bytes");
  if (start > end) {
    headers.set("Content-Range", `bytes */${size}`);
    headers.delete("Content-Length");
    return new Response(null, { status: 416, headers });
  }
  headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  headers.set("Content-Length", String(end - start + 1));
  return new Response(bytes.slice(start, end + 1), { status: 206, headers });
}
