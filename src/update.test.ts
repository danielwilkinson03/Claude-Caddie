import { expect, it } from 'vitest';
import { downloadOf, newestOf } from './update';

const tags = (...names: string[]) => names.map((name) => ({ ref: `refs/tags/${name}` }));

it('finds the newest official version by its build number, not by its place in the list', () => {
  expect(newestOf(tags('v1.0.100', 'v1.0.99', 'v1.1.70'))).toEqual({ name: '1.0.100', build: 100 });
});

it('never offers an everyday build', () => {
  expect(newestOf(tags('build-200', 'v1.0.80', 'v1.0.90-test'))?.build).toBe(80);
  expect(newestOf(tags('build-200'))).toBeNull();
});

it('offers nothing when the answer makes no sense', () => {
  for (const answer of [null, {}, { message: 'API rate limit exceeded' }, [null, {}, { ref: 5 }]]) expect(newestOf(answer)).toBeNull();
});

it('links straight to the file for that version', () => {
  expect(downloadOf({ name: '1.0.80', build: 80 })).toMatch(/\/releases\/download\/v1\.0\.80\/claude-caddie\.apk$/);
});
