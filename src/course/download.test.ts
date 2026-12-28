import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CourseError, courseQuery, downloadCourse, findByName, findNearby } from './download';
import type { FoundCourse } from './download';
import { FAKE_ID, fakeCourse, fakeSpot } from './fakeCourse';
import { holeDistances } from './holeDistances';
import { parseCourses } from './osm';
import type { OsmElement } from './osm';
import { pack, unpack } from './pack';
import { isUsable } from '../storage/validate';
import { getCourse, saveCourse, summarise } from './saved';

const found: FoundCourse = {
  id: FAKE_ID, name: 'Example Links', place: '', awayM: null,
  bounds: { minlat: 29.99, minlon: -40.01, maxlat: 30.01, maxlon: -39.99 },
};
const reply = (body: unknown, ok = true) => ({ ok, status: ok ? 200 : 504, json: async () => body });
const calls: { url: string; query: string }[] = [];
let answer: (url: string) => unknown;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 1000 });
  calls.length = 0;
  vi.stubGlobal('fetch', async (url: string, init?: { body?: URLSearchParams }) => {
    calls.push({ url, query: init?.body?.get('data') ?? '' });
    return answer(url);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('downloading a course', () => {
  it('survives saving and loading without moving anything', async () => {
    answer = () => reply({ elements: fakeCourse.elements });
    const saved = await downloadCourse(found, 5);
    const loaded = JSON.parse(JSON.stringify(saved)) as typeof saved;
    const before = parseCourses(FAKE_ID, 'x', fakeCourse.elements)[0]!;
    const after = parseCourses(FAKE_ID, 'x', loaded.elements.map(unpack))[0]!;
    expect(after.features.map((f) => f.id)).toEqual(before.features.map((f) => f.id));
    after.holes[0]!.green!.rings[0]!.forEach((p, i) => {
      expect(p.lat).toBeCloseTo(before.holes[0]!.green!.rings[0]![i]!.lat, 6);
      expect(p.lon).toBeCloseTo(before.holes[0]!.green!.rings[0]![i]!.lon, 6);
    });
  });
  it('keeps the gap where a lake runs off the download', () => {
    const lake: OsmElement = { type: 'way', id: 1, tags: { natural: 'water', source: 'x' }, geometry: [fakeSpot(0), fakeSpot(1), null, null, fakeSpot(9), fakeSpot(10)] };
    const back = unpack(pack(lake));
    expect(back.tags).toEqual({ natural: 'water' });
    expect(back.geometry!.map((p) => p === null)).toEqual([false, false, true, false, false]);
  });
  it('tries the second map server when the first fails or cuts its answer short', async () => {
    answer = (url) => (url.includes('overpass-api.de') ? reply({ elements: [], remark: 'runtime error: timed out' }) : reply({ elements: fakeCourse.elements }));
    await expect(downloadCourse(found, 5)).resolves.toMatchObject({ id: FAKE_ID });
    expect(calls).toHaveLength(2);
  });
  it('explains a busy server and a course with no holes', async () => {
    answer = () => reply({}, false);
    await expect(downloadCourse(found, 5)).rejects.toThrow('busy');
    answer = () => reply({ elements: [] });
    await expect(downloadCourse(found, 5)).rejects.toThrow("holes aren't drawn");
    await expect(downloadCourse({ ...found, id: 'way/1);x' }, 5)).rejects.toBeInstanceOf(CourseError);
  });
  it('says there is no connection when nothing answers', async () => {
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(findNearby(fakeSpot(0))).rejects.toThrow('No connection');
    await expect(findByName('example golf')).rejects.toThrow('No connection');
  });
  it('asks well-formed questions', async () => {
    answer = () => reply({ elements: [] });
    await findNearby(fakeSpot(0));
    for (const q of [calls[0]!.query, courseQuery(found)]) {
      expect(q).not.toMatch(/!\(|undefined|NaN/);
      expect(q).toMatch(/^\[out:json\]\[timeout:\d+\];/);
    }
    expect(calls[0]!.query).toContain('[name](around:25000,30.0000,-40.0000)');
  });
  it('keeps only golf courses from a name search', async () => {
    const place = { osm_type: 'way', osm_id: 1, type: 'golf_course', name: 'Example Links', display_name: 'Example Links, Road, Town, County, 00000, Country', boundingbox: ['1', '2', '3', '4'] };
    answer = () => reply([place, { ...place, type: 'restaurant' }]);
    const list = await findByName('example');
    expect(list).toHaveLength(1);
    expect(list[0]!.bounds).toEqual({ minlat: 1, maxlat: 2, minlon: 3, maxlon: 4 });
  });
});

describe('a saved course', () => {
  beforeEach(async () => {
    answer = () => reply({ elements: fakeCourse.elements });
    await saveCourse(await downloadCourse(found, 5));
    answer = () => {
      throw new Error('no signal');
    };
  });
  it('is read back with no connection', () => {
    calls.length = 0;
    expect(summarise(getCourse(FAKE_ID)!).holes[0]).toEqual({ number: 1, par: 4, strokeIndex: 7 });
    expect(getCourse('way/2')).toBeNull();
    expect(calls).toHaveLength(0);
  });
  it('is accepted from a backup only when it is whole', async () => {
    const saved = await (async () => {
      answer = () => reply({ elements: fakeCourse.elements });
      return JSON.parse(JSON.stringify(await downloadCourse(found, 5))) as Record<string, unknown> & { elements: object[] };
    })();
    const broken = (change: object) => isUsable('courses', FAKE_ID, { ...saved, ...change });
    expect(broken({})).toBe(true);
    expect(broken({ id: 'way/2' })).toBe(false);
    expect(broken({ elements: null })).toBe(false);
    expect(broken({ elements: [null] })).toBe(false);
    expect(broken({ elements: [{ ...saved.elements[1], line: [[1, 'x']] }] })).toBe(false);
    expect(broken({ elements: [{ ...saved.elements[1], tags: { golf: 5 } }] })).toBe(false);
  });
  it('gives Claude measured distances, or a reason there are none', async () => {
    const fix = (accuracyM: number, up = 0) => ({ ...fakeSpot(up), accuracyM, at: 1000 });
    const good = await holeDistances(FAKE_ID, 1, fix(4), 1000);
    expect(good).toMatchObject({ centerYards: 400 });
    expect(good!.hazards[1]).toMatchObject({ name: '2 bunkers left', reachYards: 221 });
    expect((await holeDistances(FAKE_ID, 1, fix(20), 1000))!.note).toContain('off by 22 yards');
    expect(await holeDistances(FAKE_ID, 1, fix(80), 1000)).toMatchObject({ centerYards: null, hazards: [] });
    expect(await holeDistances(FAKE_ID, 1, fix(4, -5000), 1000)).toMatchObject({ centerYards: null });
    expect((await holeDistances(FAKE_ID, 3, { ...fakeSpot(0, 400), accuracyM: 4, at: 1000 }, 1000))!.note).toContain('green is not on the map');
    expect(await holeDistances(FAKE_ID, 4, fix(4), 1000)).toBeNull();
    expect(await holeDistances('way/2', 1, fix(4), 1000)).toBeNull();
  });
});
