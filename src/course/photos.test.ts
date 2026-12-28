import 'fake-indexeddb/auto';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { expect, it, vi } from 'vitest';
import type { SavedCourse } from './download';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { distanceMetres } from './geo';
import { parseCourses } from './osm';
import { pack } from './pack';
import { backdropFor, cornerAt, downloadPhotos, photoAddress, squarePosition, squaresFor } from './photos';
import { fitCourse, fitHole } from './view';

vi.stubGlobal('window', globalThis); // The browser version of the file plugin looks for its database there.

const course = parseCourses(FAKE_ID, 'Example', fakeCourse.elements)[0]!;
const property: SavedCourse = { format: 1, id: FAKE_ID, name: 'Example', downloadedAt: 0, elements: fakeCourse.elements.map(pack) };
const all = (url: string | null = 'x') => new Map(squaresFor(property).map((s) => [s.key, url]));

it('puts a place back where it was', () => {
  const p = fakeSpot(250, 40);
  const { x, y } = squarePosition(p, 17);
  expect(distanceMetres(cornerAt(17, x, y), p)).toBeLessThan(0.01);
});

it('lines each photo up with the map to within a foot', () => {
  const hole = course.holes[0]!;
  const view = fitHole(hole.line!, hole.green, null, 280, 600);
  const { photos, shown, gaps } = backdropFor(all(), view, 280, 600);
  expect([shown, gaps]).toEqual([true, false]);
  for (const spot of [fakeSpot(0), fakeSpot(400), fakeSpot(200, 40)]) {
    const hits = photos.filter((photo) => {
      const [z, x, y] = photo.key.split('-').map(Number) as [number, number, number];
      const at = squarePosition(spot, z);
      const [u, v] = [at.x - x, at.y - y];
      if (u < 0 || u > 1 || v < 0 || v > 1) return false;
      const [a, b, c, d, e, f] = photo.transform.slice(7, -1).split(' ').map(Number) as [number, number, number, number, number, number];
      const on = view.toScreen(spot);
      expect(Math.hypot(a * u + c * v + e - on.x, b * u + d * v + f - on.y) / view.scale).toBeLessThan(0.3);
      return true;
    });
    expect(hits.length).toBeGreaterThan(0);
  }
});

it('has saved what every hole and the whole course need', () => {
  for (const h of course.holes.filter((h) => h.line))
    for (const [w, tall] of [[280, 340], [280, 600], [396, 380]] as const)
      expect(backdropFor(all(), fitHole(h.line!, h.green, null, w, tall), w, tall).gaps).toBe(false);
  expect(backdropFor(all(), fitCourse(course, 380, 460), 380, 460)).toMatchObject({ shown: true, gaps: false });
});

it('shows the drawn map until photos arrive, and where there are none', () => {
  const view = fitCourse(course, 380, 460);
  expect(backdropFor(new Map(), view, 380, 460).shown).toBe(false);
  expect(backdropFor(all(null), view, 380, 460).shown).toBe(false);
  // A course by the sea: some squares have no photo.
  const have = all();
  const { x, y } = squarePosition(fakeSpot(300), 17);
  have.set(`17-${Math.floor(x)}-${Math.floor(y)}`, null);
  have.set(`15-${Math.floor(x / 4)}-${Math.floor(y / 4)}`, null);
  expect(backdropFor(have, view, 380, 460)).toMatchObject({ shown: true, gaps: true });
});

it('asks only for a map square', () => {
  const url = new URL(photoAddress(squaresFor(property)[0]!));
  expect(url.protocol).toBe('https:');
  expect([...url.searchParams.keys()].sort()).toEqual(['bbox', 'bboxSR', 'compressionQuality', 'f', 'format', 'imageSR', 'interpolation', 'renderingRule', 'size']);
});

it('carries on where it stopped, and gives up when nothing answers', async () => {
  const total = squaresFor(property).length;
  const none = vi.fn(() => Promise.reject(new Error('offline')));
  await downloadPhotos([property], none);
  expect(none.mock.calls.length).toBeLessThan(10);

  let left = 5;
  await downloadPhotos([property], () => (left-- > 0 ? Promise.resolve('AAAA') : Promise.reject(new Error('lost signal'))));
  const rest = vi.fn(() => Promise.resolve(null));
  await downloadPhotos([property, property], rest);
  expect(rest).toHaveBeenCalledTimes(total - 5);
  const names = (await Filesystem.readdir({ path: 'photos', directory: Directory.Data })).files.map((f) => f.name);
  expect(names.filter((n) => n.endsWith('.jpg'))).toHaveLength(5);
  expect(names.filter((n) => n.endsWith('.none'))).toHaveLength(total - 5);
  expect(names.filter((n) => n.endsWith('.part'))).toEqual([]);

  // After a restart it knows what it has.
  vi.resetModules();
  const fresh = await import('./photos');
  const again = vi.fn(() => Promise.resolve(null));
  await fresh.downloadPhotos([property], again);
  expect(again).not.toHaveBeenCalled();
});
