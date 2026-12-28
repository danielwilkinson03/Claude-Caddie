// Made-up aerial photos for the made-up course, drawn from the same map so that a photo in the wrong place shows.
import { crc32, deflateSync } from 'node:zlib';

/** A PNG picture. `paint` gives the red, green and blue of a pixel as one number. */
export function png(size, paint) {
  const rows = Buffer.alloc(size * (1 + size * 3));
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) rows.writeUIntBE(paint(c, r), r * (size * 3 + 1) + 1 + c * 3, 3);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([start, chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const COLOURS = { bunker: 0xe8d9b0, green: 0x8fbf6a, water: 0x1f3a4d, tee: 0x86b062, fairway: 0x6f9a50 };

/** Answers a photo request. Send it as image/jpeg, which is how the service marks a photo that fills its square. `course` is the parsed made-up course and `inRing` is `pointInRing`. */
export function fakePhoto(url, course, inRing) {
  const [west, south, east] = url.searchParams.get('bbox').split(',').map(Number);
  const size = 256;
  const step = (east - west) / size;
  const R = 6378137;
  const flat = (p) => ({ x: ((p.lon * Math.PI) / 180) * R, y: Math.asinh(Math.tan((p.lat * Math.PI) / 180)) * R });
  const areas = Object.keys(COLOURS).flatMap((kind) =>
    course.features.filter((f) => f.kind === kind).flatMap((f) => f.rings.map((ring) => ({ kind, ring: ring.map(flat) }))));
  return png(size, (c, r) => {
    const p = { x: west + (c + 0.5) * step, y: south + (size - r - 0.5) * step };
    const hit = areas.find((a) => inRing(p, a.ring));
    if (hit) return COLOURS[hit.kind];
    // Rough and trees.
    const tree = Math.sin(p.x / 9) * Math.sin(p.y / 11) + Math.sin(p.x / 23 + p.y / 17) > 1;
    return tree ? 0x2c4226 : 0x55703f;
  });
}
