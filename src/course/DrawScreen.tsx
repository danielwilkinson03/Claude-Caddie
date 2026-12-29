// Setting up holes the map doesn't have: he taps each tee and green on the aerial photo, and the app finds the green's
// edge. Everything he places is saved at once, and works without signal once the photos are on the phone.

import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { store, useDoc, useList } from '../storage/store';
import type { CourseDrawing, LatLon, PlacedHazard, PlacedHole } from '../types';
import { useBack } from '../ui/back';
import { Icon } from '../ui/icons';
import { Screen } from '../ui/Screen';
import { Sheet } from '../ui/Sheet';
import type { SavedCourse } from './download';
import './draw.css';
import { finishOn, lineOf, middleOf, placeKey } from './drawing';
import { distanceYards, lineLength, nearestOnLine, pointInRing, projectionAt, YARDS_PER_METRE } from './geo';
import type { XY } from './geo';
import { crossesItself, findOutline } from './outline';
import type { Traceable } from './outline';
import { cutPatch, useBackdrop, usePhotoProgress } from './photos';
import { Credit, Ground, pathOf, useSize } from './picture';
import { changeDrawing, coursesIn, mapOf, propertyId, rememberPar } from './saved';
import { freeView } from './view';

/** Zoomed out further than this, a tap is too rough to place anything, so it zooms in instead. */
const EXACT = 1.2;
const [CLOSEST, FURTHEST] = [8, 0.08];
/** How close to look at each thing, in pixels per metre. */
const ZOOM = { tee: 1.4, exact: 2.4, findGreen: 0.75, green: 4 };
const TAP_PX = 10;
const NEAR_PX = 26;
const COUNTS = [9, 18, 27, 36] as const;

const NAMES: Record<Traceable, string> = { green: 'green', bunker: 'bunker', water: 'water' };

interface Look {
  middle: LatLon;
  scale: number;
}

/** What the next tap on the photo means. */
type Step =
  | { name: 'tee' }
  | { name: 'green'; tee: LatLon | null }
  | { name: 'hazards' }
  | { name: 'finding'; what: Traceable }
  | { name: 'check'; what: Traceable; tee: LatLon | null; edge: LatLon[] }
  | { name: 'trace'; what: Traceable; tee: LatLon | null; edge: LatLon[]; lost: boolean }
  | { name: 'placed' };

interface Slot {
  key: string;
  label: string;
  /** The map has this hole's line, so only its green is missing. */
  line: LatLon[] | null;
}

function slotsOf(saved: SavedCourse, courseId: string, drawing: CourseDrawing | undefined): Slot[] {
  if (drawing?.count) return Array.from({ length: drawing.count }, (_, i) => ({ key: String(i + 1), label: String(i + 1), line: null }));
  const course = mapOf(saved).courses.find((c) => c.id === courseId);
  return (course?.holes ?? [])
    .filter((h) => !h.line || !h.green)
    .map((h) => ({ key: placeKey(courseId, h.number), label: String(h.number), line: h.line }));
}

/** The hole as it will be played: his own line, or the map's one finishing on the green he placed. */
const wholeLine = (slot: Slot, hole: PlacedHole): LatLon[] | null =>
  hole.tee ? lineOf(hole.tee, hole) : slot.line && finishOn(slot.line, hole.green);

const yardsAlong = (line: LatLon[]) => Math.round(lineLength(line.map(projectionAt(line[0]!).toXY)) * YARDS_PER_METRE);

export function DrawScreen({ courseId, onBack }: { courseId: string; onBack: () => void }) {
  const id = propertyId(courseId);
  const saved = useDoc<string, SavedCourse>('courses', id);
  const drawing = useDoc('courseDrawings', id);
  if (!saved) return <Screen title="Set up holes" onBack={onBack}><p className="notice">This course isn't on the phone any more.</p></Screen>;
  if (!drawing?.count && !mapOf(saved).courses.length) return <HowMany saved={saved} drawing={drawing} onBack={onBack} />;
  // A new number of holes starts again from the first one still to place.
  return <Placer key={drawing?.count} saved={saved} courseId={courseId} drawing={drawing} onBack={onBack} />;
}

function HowMany({ saved, drawing, onBack }: { saved: SavedCourse; drawing: CourseDrawing | undefined; onBack: () => void }) {
  return (
    <Screen title={saved.name} onBack={onBack}>
      <p>Nobody has drawn this course's holes on the map yet, so you show the app where they are on the satellite photo. You do it once, and it takes about 5 minutes for 18 holes.</p>
      <ol className="dr-steps">
        <li>Tap the tee.</li>
        <li>Tap the green. The app finds its edge, and you check it.</li>
        <li>Go on to the next hole. Bunkers and water are optional.</li>
      </ol>
      <h2>How many holes does it have?</h2>
      <div className="row dr-counts">
        {COUNTS.map((count) => (
          <button key={count} className="btn" onClick={() => changeDrawing(saved, (d) => ({ ...d, count }))}>
            {count}
          </button>
        ))}
      </div>
      <p className="muted">Every hole starts as par 4 or a guess from its length, and you can correct it. It's saved as you go, so you can stop and carry on later.</p>
      {!drawing?.hazards.length && (
        <button
          className="btn quiet"
          onClick={() => {
            void store.delete('courses', saved.id);
            onBack();
          }}
        >
          Wrong course? Take it off the phone
        </button>
      )}
    </Screen>
  );
}

function Placer({ saved, courseId, drawing, onBack }: { saved: SavedCourse; courseId: string; drawing: CourseDrawing | undefined; onBack: () => void }) {
  const slots = useMemo(() => slotsOf(saved, courseId, drawing), [saved, courseId, drawing?.count]);
  const holes = drawing?.holes ?? {};
  /** Not placed, or placed for him and not checked. */
  const waiting = (s: Slot) => !holes[s.key] || !!holes[s.key]!.unchecked;
  const [index, setIndex] = useState(() => Math.max(0, slots.findIndex(waiting)));
  const slot = slots[index];
  const placed = slot && holes[slot.key];
  const first = (s: Slot | undefined): Step => (!s ? { name: 'hazards' } : holes[s.key] ? { name: 'placed' } : s.line ? { name: 'green', tee: null } : { name: 'tee' });
  const [step, setStep] = useState<Step>(() => first(slot));
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const photos = usePhotoProgress(saved);
  const courses = coursesIn(saved);
  useBack(() => {
    if (step.name === 'check' || step.name === 'trace') again();
    else onBack();
  });

  const [box, size] = useSize();
  const [look, setLook] = useState<Look | null>(null);
  /** Counts searches, so that a slow one can't answer after he has moved on. */
  const search = useRef(0);

  const everything = useMemo(() => {
    const map = mapOf(saved);
    const lines = map.courses.flatMap((c) => c.holes.flatMap((h) => h.line ?? []));
    return [...map.boundary.flat(), ...lines];
  }, [saved]);
  const showAll = () => setLook(size.w ? fit(everything, size.w, size.h) : null);

  /** Where to look for what he has to tap next. */
  const lookFor = (i: number, next: Step) => {
    const s = slots[i];
    const mine = s && holes[s.key];
    if (next.name === 'placed' && mine) {
      const line = wholeLine(s, mine);
      if (line) return setLook(fit([...line, ...mine.green], size.w, size.h));
    }
    if (next.name === 'green' && s?.line) return setLook({ middle: s.line.at(-1)!, scale: ZOOM.exact });
    // The next tee is usually close to the last green.
    const before = slots.slice(0, i).reverse().map((b) => holes[b.key]).find(Boolean);
    if (next.name === 'tee' && before) return setLook({ middle: middleOf(before.green), scale: ZOOM.tee });
    showAll();
  };
  const ready = size.w > 0 && size.h > 0;
  useEffect(() => {
    if (ready && !look) lookFor(index, step);
  }, [ready]);
  // The buttons under the photo change with each step, so a whole hole has to be fitted again to what is left.
  useEffect(() => {
    if (ready && step.name === 'placed') lookFor(index, step);
  }, [size.w, size.h]);

  const go = (i: number) => {
    search.current++;
    const next = first(slots[i]);
    setHint(null);
    setIndex(i);
    setStep(next);
    lookFor(i, next);
  };
  const hazards = () => {
    search.current++;
    setHint(null);
    setStep({ name: 'hazards' });
    if (step.name !== 'placed') showAll();
  };
  /** Back to choosing the green or hazard. */
  function again() {
    search.current++;
    setHint(null);
    if (step.name !== 'check' && step.name !== 'trace') return;
    setStep(step.what === 'green' ? { name: 'green', tee: step.tee } : { name: 'hazards' });
  }

  const find = async (at: LatLon, what: Traceable, tee: LatLon | null) => {
    const mine = ++search.current;
    setHint(null);
    if (what === 'green') setLook({ middle: at, scale: ZOOM.green });
    // The map sometimes has a green without the hole that ends on it, and that outline is better than a new one.
    const flat = projectionAt(at);
    const known = what === 'green' && mapOf(saved).features.filter((f) => f.kind === 'green').flatMap((f) => f.rings).find((r) => pointInRing({ x: 0, y: 0 }, r.map(flat.toXY)));
    if (known) return setStep({ name: 'check', what, tee, edge: known.slice(0, -1) });
    setStep({ name: 'finding', what });
    const cut = await cutPatch(at, what);
    // Lets the screen say it is looking before the search holds everything up.
    await new Promise((r) => setTimeout(r, 30));
    if (mine !== search.current) return;
    const ring = cut && findOutline(cut.patch, what);
    if (mine !== search.current) return;
    setStep(ring ? { name: 'check', what, tee, edge: ring.map(cut.toMap) } : { name: 'trace', what, tee, edge: [], lost: true });
  };

  const tap = (at: LatLon, screen: XY, toScreen: (p: LatLon) => XY) => {
    if (!look) return;
    const rough = look.scale < EXACT;
    if (rough && (step.name === 'tee' || step.name === 'green' || step.name === 'hazards' || step.name === 'trace')) {
      setLook({ middle: at, scale: ZOOM.exact });
      if (step.name !== 'hazards') setHint(step.name === 'trace' ? 'Now tap round the edge.' : 'Now tap the exact spot.');
      return;
    }
    if (step.name === 'tee') {
      setHint(null);
      setStep({ name: 'green', tee: at });
      setLook({ middle: at, scale: ZOOM.findGreen });
    } else if (step.name === 'green') {
      if (step.tee && distanceYards(step.tee, at) < 40) return setHint("That's right beside the tee. Tap the middle of the green.");
      void find(at, 'green', step.tee);
    } else if (step.name === 'trace') {
      setHint(null);
      setStep({ ...step, edge: [...step.edge, at] });
    } else if (step.name === 'placed' && placed?.tee) {
      const near = placed.bends.findIndex((b) => away(toScreen(b), screen) < NEAR_PX);
      const flat = projectionAt(placed.tee);
      const line = lineOf(placed.tee, placed).map(flat.toXY);
      const along = nearestOnLine(flat.toXY(at), line).along;
      const before = placed.bends.filter((b) => nearestOnLine(flat.toXY(b), line).along < along).length;
      const bends = near >= 0 ? placed.bends.filter((_, i) => i !== near) : [...placed.bends.slice(0, before), at, ...placed.bends.slice(before)];
      if (bends.length <= 4) changeDrawing(saved, (d) => ({ ...d, holes: { ...d.holes, [slot!.key]: { ...placed, bends } } }));
    }
  };

  const accept = (what: Traceable, tee: LatLon | null, edge: LatLon[]) => {
    const flat = projectionAt(edge[0]!);
    if (crossesItself(edge.map(flat.toXY))) return setHint('That line crosses itself. Undo the last few points, and go round the edge in order.');
    setHint(null);
    if (what === 'green') {
      const hole = { tee, bends: [], green: edge };
      changeDrawing(saved, (d) => ({ ...d, holes: { ...d.holes, [slot!.key]: hole } }));
      setStep({ name: 'placed' });
      const line = wholeLine(slot!, hole);
      if (line) setLook(fit([...line, ...edge], size.w, size.h));
    } else {
      changeDrawing(saved, (d) => ({ ...d, hazards: [...d.hazards, { id: Math.max(0, ...d.hazards.map((h) => h.id)) + 1, kind: what, edge }] }));
      setStep({ name: 'hazards' });
    }
  };

  const [kind, setKind] = useState<PlacedHazard['kind']>('bunker');
  const onTap = (at: LatLon, screen: XY, toScreen: (p: LatLon) => XY) => {
    if (step.name === 'hazards' && look && look.scale >= EXACT) {
      const flat = projectionAt(at);
      const onMap = mapOf(saved).features.some((f) => f.kind === kind && f.rings.some((r) => pointInRing({ x: 0, y: 0 }, r.map(flat.toXY))));
      if (onMap) return setHint(`That ${kind === 'bunker' ? 'bunker' : 'water'} is already on the map.`);
      const hit = drawing?.hazards.find((h) => pointInRing({ x: 0, y: 0 }, h.edge.map(flat.toXY)));
      if (hit) changeDrawing(saved, (d) => ({ ...d, hazards: d.hazards.filter((h) => h.id !== hit.id) }));
      else void find(at, kind, null);
    } else tap(at, screen, toScreen);
  };

  const unchecked = slots.filter((s) => holes[s.key]?.unchecked).length;
  const left = slots.filter((s) => !holes[s.key]);
  const nextIndex = [...slots.keys()].map((k) => (index + 1 + k) % slots.length).find((i) => i !== index && waiting(slots[i]!));
  const played = placed && wholeLine(slot!, placed);
  const yards = played && yardsAlong(played);
  const mine = slot && courses.flatMap((c) => c.holes.map((h) => ({ c, h }))).find(({ h }) => h.green?.id === `placed/green/${slot.key}`);
  const notes = useList('courseNotes');
  const par = mine && (notes.find((n) => n.id === mine.c.id)?.holes.find((h) => h.number === mine.h.number)?.par ?? (mine.h.parKnown ? mine.h.par : null));
  const edge = step.name === 'check' || step.name === 'trace' ? step.edge : null;

  const say = {
    tee: `Tap the tee of hole ${slot?.label}.`,
    green: `Tap the middle of the green on hole ${slot?.label}.`,
    hazards: kind === 'bunker' ? 'Tap a bunker to add it. Tap an added one to remove it.' : 'Tap a pond to add it. Tap an added one to remove it.',
    finding: 'Looking for the edge…',
    check: `Is the white line the edge of the ${step.name === 'check' ? NAMES[step.what] : ''}?`,
    trace:
      step.name === 'trace'
        ? step.edge.length
          ? 'Keep going round the edge, in order.'
          : `${step.lost ? "The app couldn't see the edge here. " : ''}Tap round the edge of the ${NAMES[step.what]}, in order.`
        : '',
    placed: placed?.unchecked ? `Hole ${slot?.label} was placed for you, ${yards} yd long. Are its tee and green right?` : `Hole ${slot?.label} is ${yards} yd from tee to green. Check that with the scorecard.`,
  }[step.name];

  return (
    <main className="round dr">
      <header className="round-head">
        <button className="btn step" aria-label="Back" onClick={onBack}>
          <Icon name="back" />
        </button>
        <button className="btn dr-title" onClick={() => setMenu(true)}>
          <span className="grow">
            {step.name === 'hazards' || !slot ? 'Bunkers and water' : `Hole ${slot.label}`}
            <small>{left.length ? `${slots.length - left.length} of ${slots.length} holes placed` : unchecked ? `${unchecked} of ${slots.length} still to check` : 'Every hole placed'}</small>
          </span>
          <span>All holes</span>
        </button>
      </header>
      <p className="dr-say" role="status">
        {hint ?? say}
      </p>
      <PhotoMap
        saved={saved}
        box={box}
        size={size}
        look={look}
        onLook={setLook}
        onTap={onTap}
        slots={slots}
        drawing={drawing}
        current={step.name === 'hazards' ? null : (slot?.key ?? null)}
        tee={step.name === 'green' || step.name === 'check' || step.name === 'trace' ? step.tee : null}
        edge={edge}
        open={step.name === 'trace'}
      />
      {photos.done < photos.total ? (
        <p className="notice">
          {photos.cantSave ? "The satellite photos can't be saved. Check that the phone has free space." : `Getting satellite photos, ${photos.done} of ${photos.total}. This needs a connection.`}
        </p>
      ) : (
        !photos.some && <p className="notice">There are no satellite photos of this place. They cover the U.S. except Alaska and Hawaii.</p>
      )}
      {step.name === 'check' && (
        <div className="row">
          <button className="btn" onClick={() => setStep({ ...step, name: 'trace', edge: [], lost: false })}>
            No, I'll draw it
          </button>
          <button className="btn primary" onClick={() => accept(step.what, step.tee, step.edge)}>
            Yes
          </button>
        </div>
      )}
      {step.name === 'trace' && (
        <div className="row">
          <button className="btn" onClick={() => (step.edge.length ? setStep({ ...step, edge: step.edge.slice(0, -1) }) : again())}>
            {step.edge.length ? 'Undo' : 'Go back'}
          </button>
          <button className="btn primary" disabled={step.edge.length < 5} onClick={() => accept(step.what, step.tee, step.edge)}>
            Done
          </button>
        </div>
      )}
      {step.name === 'green' && step.tee && (
        <button className="btn" onClick={() => setStep({ name: 'tee' })}>
          Move the tee
        </button>
      )}
      {step.name === 'placed' && placed && (
        <>
          {placed.tee && <p className="muted dr-tip">Dogleg? Tap where it bends. Tap a bend again to remove it.</p>}
          {mine && (
            <div className="row dr-par" role="group" aria-label="Par">
              <span className="label">{par ? 'Par' : 'Par?'}</span>
              {[3, 4, 5].map((n) => (
                <button key={n} className={`btn ${par === n ? 'on' : ''}`} aria-pressed={par === n} aria-label={`Par ${n}`} onClick={() => rememberPar(mine.c.id, mine.c.name, mine.h.number, n)}>
                  {n}
                </button>
              ))}
            </div>
          )}
          <div className="row">
            <button
              className="btn"
              onClick={() => {
                const next: Step = slot!.line ? { name: 'green', tee: null } : { name: 'tee' };
                setStep(next);
                setLook({ middle: next.name === 'tee' && placed.tee ? placed.tee : middleOf(placed.green), scale: ZOOM.tee });
              }}
            >
              Place it again
            </button>
            <button
              className="btn primary"
              onClick={() => {
                if (placed.unchecked) changeDrawing(saved, (d) => ({ ...d, holes: { ...d.holes, [slot!.key]: { ...placed, unchecked: false } } }));
                if (nextIndex === undefined) hazards();
                else go(nextIndex);
              }}
            >
              {placed.unchecked ? "Yes, it's right" : nextIndex === undefined ? 'Bunkers, water' : `Hole ${slots[nextIndex]!.label}`}
            </button>
          </div>
        </>
      )}
      {step.name === 'hazards' && (
        <div className="row" role="group" aria-label="What to add">
          {(['bunker', 'water'] as const).map((k) => (
            <button key={k} className={`btn ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {k === 'bunker' ? 'Bunker' : 'Water'}
            </button>
          ))}
          <button className="btn primary" onClick={onBack}>
            Finish
          </button>
        </div>
      )}
      {menu && (
        <Sheet title={saved.name} onClose={() => setMenu(false)}>
          <p className="muted">Tap a hole to place it, or to change it.</p>
          <div className="card-grid">
            {slots.map((s, i) => (
              <button
                key={s.key}
                className={`card-hole ${waiting(s) ? '' : 'on'}`}
                aria-label={`Hole ${s.label}, ${!holes[s.key] ? 'not placed' : waiting(s) ? 'not checked' : 'placed'}`}
                onClick={() => {
                  setMenu(false);
                  go(i);
                }}
              >
                <b>{s.label}</b>
              </button>
            ))}
          </div>
          <button
            className="btn"
            onClick={() => {
              setMenu(false);
              hazards();
            }}
          >
            Bunkers and water
          </button>
          {drawing?.count && <ChangeCount saved={saved} drawing={drawing} onDone={() => setMenu(false)} />}
          <button className="btn primary" onClick={onBack}>
            Finish
          </button>
        </Sheet>
      )}
    </main>
  );
}

/** Rounds he has played refer to the course as it was set up, so this is only for before the first one. */
function ChangeCount({ saved, drawing, onDone }: { saved: SavedCourse; drawing: CourseDrawing; onDone: () => void }) {
  const played = useList('rounds').some((r) => r.courseId && propertyId(r.courseId) === saved.id);
  if (played) return null;
  return (
    <div className="row dr-counts" role="group" aria-label="Number of holes">
      <span className="label">Holes in all</span>
      {COUNTS.map((count) => (
        <button
          key={count}
          className={`btn ${drawing.count === count ? 'on' : ''}`}
          aria-pressed={drawing.count === count}
          aria-label={`${count} holes`}
          onClick={() => {
            changeDrawing(saved, (d) => ({ ...d, count }));
            onDone();
          }}
        >
          {count}
        </button>
      ))}
    </div>
  );
}

const away = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);

/** A look that has all of some points in it. */
function fit(points: LatLon[], w: number, h: number): Look | null {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon);
  const middle = { lat: (Math.min(...lats) + Math.max(...lats)) / 2, lon: (Math.min(...lons) + Math.max(...lons)) / 2 };
  const flat = projectionAt(middle);
  const reach = points.map(flat.toXY);
  const wide = 2 * Math.max(20, ...reach.map((p) => Math.abs(p.x)));
  const tall = 2 * Math.max(20, ...reach.map((p) => Math.abs(p.y)));
  return { middle, scale: Math.min((w - 50) / wide, (h - 50) / tall, ZOOM.green) };
}

interface MapProps {
  saved: SavedCourse;
  box: React.RefObject<HTMLDivElement | null>;
  size: { w: number; h: number };
  look: Look | null;
  onLook: (look: Look) => void;
  onTap: (at: LatLon, screen: XY, toScreen: (p: LatLon) => XY) => void;
  slots: Slot[];
  drawing: CourseDrawing | undefined;
  current: string | null;
  /** Placed, but not saved until its green is too. */
  tee: LatLon | null;
  /** An edge he hasn't accepted yet. `open` while he is still drawing it. */
  edge: LatLon[] | null;
  open: boolean;
}

/** The aerial photo, to drag, pinch and tap. North is up. */
function PhotoMap({ saved, box, size, look, onLook, onTap, slots, drawing, current, tee, edge, open }: MapProps) {
  const at = look ?? { middle: { lat: 0, lon: 0 }, scale: 1 };
  const view = useMemo(() => freeView(at.middle, at.scale, size.w, size.h), [at.middle, at.scale, size.w, size.h]);
  const backdrop = useBackdrop(view, size.w, size.h);
  const map = mapOf(saved);
  const ground = useMemo(() => ({ id: saved.id, name: saved.name, holes: [], features: map.features, notices: [] }), [saved, map]);
  // Two fingers move at almost the same time, so the second must build on the first before the screen has redrawn.
  const latest = useRef(at);
  latest.current = at;
  const fingers = useRef(new Map<number, XY>());
  const moved = useRef(false);

  const place = (e: PointerEvent<SVGSVGElement>): XY => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  /** Keeps the ground that was under `from` under `to`, at the new zoom. */
  const shift = (from: XY, to: XY, zoom = 1) => {
    const { middle: was, scale: old } = latest.current;
    const scale = Math.min(CLOSEST, Math.max(FURTHEST, old * zoom));
    const by = scale / old;
    latest.current = { scale, middle: freeView(was, old, size.w, size.h).toMap({ x: from.x + (size.w / 2 - to.x) / by, y: from.y + (size.h / 2 - to.y) / by }) };
    onLook(latest.current);
  };
  const middle = (points: XY[]): XY => ({ x: points.reduce((s, p) => s + p.x, 0) / points.length, y: points.reduce((s, p) => s + p.y, 0) / points.length });
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (!fingers.current.size) moved.current = false;
    else moved.current = true;
    fingers.current.set(e.pointerId, place(e));
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const before = fingers.current.get(e.pointerId);
    if (!before) return;
    const now = place(e);
    if (!moved.current && away(before, now) < TAP_PX) return;
    moved.current = true;
    const old = [...fingers.current.values()];
    fingers.current.set(e.pointerId, now);
    const fresh = [...fingers.current.values()];
    const zoom = old.length === 2 ? away(fresh[0]!, fresh[1]!) / Math.max(1, away(old[0]!, old[1]!)) : 1;
    shift(middle(old), middle(fresh), zoom);
  };
  const up = (e: PointerEvent<SVGSVGElement>) => {
    const start = fingers.current.get(e.pointerId);
    fingers.current.delete(e.pointerId);
    if (start && !moved.current && look) onTap(view.toMap(start), start, view.toScreen);
  };
  const zoom = (by: number) => shift({ x: size.w / 2, y: size.h / 2 }, { x: size.w / 2, y: size.h / 2 }, by);
  const dot = (p: LatLon, className: string, r: number, key?: number) => {
    const { x, y } = view.toScreen(p);
    return <circle key={key} className={className} cx={x} cy={y} r={r} />;
  };

  return (
    <div className={`hm-picture dr-map ${backdrop.shown ? 'photo' : ''}`} ref={box}>
      {size.w > 0 && look && (
        <svg
          width={size.w}
          height={size.h}
          role="img"
          aria-label="Satellite photo of the course. North is up."
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
        >
          <Ground course={ground} view={view} backdrop={backdrop} />
          {map.features.map((f) =>
            (f.kind === 'bunker' || f.kind === 'water') && f.rings.length > 0 && view.shows(f) ? (
              <path key={f.id} className={`dr-hazard known ${f.kind}`} d={f.rings.map((r) => pathOf(view, r, true)).join('')} />
            ) : null,
          )}
          {drawing?.hazards.map((h) => <path key={h.id} className={`dr-hazard ${h.kind}`} d={pathOf(view, h.edge, true)} />)}
          {slots.map((s) => {
            const hole = drawing?.holes[s.key];
            const line = hole ? wholeLine(s, hole) : s.line;
            // The one being placed again is hidden, so only its new place shows.
            if (!line || (s.key === current && (tee || edge))) return null;
            const mine = s.key === current;
            const from = view.toScreen(line[0]!);
            return (
              <g key={s.key} className={mine ? 'dr-mine' : 'dr-other'}>
                <path className="pv-hole" d={pathOf(view, line)} />
                {hole && <path className="dr-edge" d={pathOf(view, hole.green, true)} />}
                {mine && hole?.bends.map((b, i) => dot(b, 'dr-bend', 9, i))}
                <g className="pv-number">
                  <circle cx={from.x} cy={from.y} r={12} />
                  <text x={from.x} y={from.y + 5}>
                    {s.label}
                  </text>
                </g>
              </g>
            );
          })}
          {tee && dot(tee, 'pv-tee', 8)}
          {edge && edge.length > 0 && (
            <g className="dr-mine">
              <path className={`dr-edge ${open ? 'open' : ''}`} d={pathOf(view, edge, !open)} />
              {open && edge.map((p, i) => dot(p, 'dr-point', 5, i))}
            </g>
          )}
        </svg>
      )}
      <div className="dr-zoom">
        <button className="btn" aria-label="Zoom in" onClick={() => zoom(1.8)}>
          +
        </button>
        <button className="btn" aria-label="Zoom out" onClick={() => zoom(1 / 1.8)}>
          −
        </button>
      </div>
      <Credit backdrop={backdrop} />
    </div>
  );
}
