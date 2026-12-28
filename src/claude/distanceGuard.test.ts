import { describe, expect, it } from 'vitest';
import { LEFT_OUT, collectYards, holdBackUnfinishedNumber, removeUnknownDistances } from './distanceGuard';

const known = { yards: new Set([150, 162]), typed: new Set([137, 20]) };
const clean = (text: string) => removeUnknownDistances(text, known);

describe('removeUnknownDistances', () => {
  it.each([
    'Your 7 iron goes 150 yards.',
    'It is a 150-yard shot.',
    'Somewhere from 150 to 162 yards.',
    'You hit it **162** yards.',
    'You said 137 out, so 7 iron.',
    'You are 137 yards away.',
    'You left a 20 foot putt.',
    'You averaged 92 over 18 holes with 34 putts.',
    'You had 3 three-putts on 9 holes.',
    'You made par on hole 7 and doubled 12.',
    'You got to the green in 2 to the front pin.',
  ])('keeps %s', (text) => expect(clean(text)).toBe(text));

  it.each([
    ['Hit it 155 yards.', `Hit it ${LEFT_OUT}.`],
    ['A 155-yard shot', `A ${LEFT_OUT} shot`],
    ['about 150-170 yds', `about ${LEFT_OUT}`],
    ['**155** yards', `**${LEFT_OUT}`],
    ['Practice putts from 6 feet.', `Practice putts from ${LEFT_OUT}.`],
    ['It is 150 metres.', `It is ${LEFT_OUT}.`],
    ['Aim ten yards left', `Aim ${LEFT_OUT} left`],
    ['One hundred and fifty yards', LEFT_OUT],
    ['You have 155 out.', `You have ${LEFT_OUT} out.`],
    ['It is 155 to the pin.', `It is ${LEFT_OUT} to the pin.`],
    ['Your driver carries about 240.', `Your driver carries about ${LEFT_OUT}.`],
  ])('takes the invented distance out of "%s"', (text, expected) => expect(clean(text)).toBe(expected));
});

it('never flashes a half-arrived distance while streaming', () => {
  const answer = 'Take the 7 iron because it is 155 yards to the middle of the green today.';
  for (let i = 0; i <= answer.length; i++) {
    expect(clean(holdBackUnfinishedNumber(answer.slice(0, i)))).not.toMatch(/15|155/);
  }
});

it('collects only numbers stored as yards', () => {
  const yards = new Set<number>();
  collectYards(
    { hole: 7, clubs: [{ enteredCarryYards: 145, measuredShots: 12 }], targetsYards: { front: 120, back: 141 } },
    yards,
  );
  expect(yards).toEqual(new Set([145, 120, 141]));
});
