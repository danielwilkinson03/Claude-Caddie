import { expect, it } from 'vitest';
import { downloadOf, findNewest, officialIn } from './update';

const tags = (...names: string[]) => names.map((name) => ({ ref: `refs/tags/${name}` }));
const v = (name: string) => ({ name, build: Number(name.split('.')[2]) });
/** GitHub with these tags, where only the versions in `published` still have a file. */
const github = (names: string[], published = names) => async (path: string) => {
  if (path.startsWith('/git/')) return Response.json(tags(...names));
  const name = path.replace('/releases/tags/', '');
  return published.includes(name) ? Response.json({ assets: [{ name: 'claude-caddie.apk' }] }) : new Response('', { status: 404 });
};

it('puts official versions in order of build number, not of the list', () => {
  expect(officialIn(tags('v1.0.99', 'v1.0.100', 'v1.1.70')).map((x) => x.build)).toEqual([100, 99, 70]);
});

it('never offers an everyday build', () => {
  expect(officialIn(tags('build-200', 'v1.0.80', 'v1.0.90-test'))).toEqual([v('1.0.80')]);
});

it('offers nothing when the answer makes no sense', () => {
  for (const answer of [null, {}, { message: 'API rate limit exceeded' }, [null, {}, { ref: 5 }]]) expect(officialIn(answer)).toEqual([]);
});

it('skips a version that was withdrawn', async () => {
  expect(await findNewest(v('1.0.70'), github(['v1.0.70', 'v1.0.75', 'v1.0.80'], ['v1.0.70', 'v1.0.75']))).toEqual(v('1.0.75'));
  expect(await findNewest(v('1.0.70'), github(['v1.0.80'], []))).toBeNull();
});

it('never offers something older than what is installed', async () => {
  expect(await findNewest(v('1.0.90'), github(['v1.0.80']))).toEqual(v('1.0.90'));
});

it('reports a refusal as a failure, not as "nothing newer"', async () => {
  await expect(findNewest(v('1.0.70'), async () => new Response('', { status: 403 }))).rejects.toThrow();
});

it('links straight to the file for that version', () => {
  expect(downloadOf(v('1.0.80'))).toMatch(/\/releases\/download\/v1\.0\.80\/claude-caddie\.apk$/);
});
