import { useEffect, useRef, useState } from 'react';
import { useGps } from '../gps/gps';
import { useList } from '../storage/store';
import type { CourseSummary, TeeRating } from '../types';
import { Icon } from '../ui/icons';
import './course.css';
import { CourseError, downloadCourse, findByName, findNearby } from './download';
import { CourseOptions } from './CourseOptions';
import type { FoundCourse, SavedCourse } from './download';
import { isBusy, setJob, useJob } from './job';
import { teeFor } from './notes';
import { usePhotoProgress } from './photos';
import { propertyId, coursesIn, mapOf, saveCourse, usePlayable, useSavedCourses, useWithoutHoles } from './saved';
import type { Playable } from './saved';

/** Starts a round. The course's holes are the ones to play, in playing order. */
export type Pick = (course: CourseSummary, tee: TeeRating | null) => void;

/**
 * Every saved course, and a way to download more. Tapping a course plays it or, when there is an `onLook` to open its
 * map with, shows its details. `onPick` is null when a round can't be started. `onDraw` opens the screen for placing holes
 * the map doesn't have.
 */
export function CoursePicker({ onPick, onLook, onDraw }: { onPick: Pick | null; onLook?: (courseId: string) => void; onDraw: (courseId: string) => void }) {
  const browse = !!onLook;
  const all = usePlayable();
  const rounds = useList('rounds');
  const lastPlayed = (id: string) => Math.max(0, ...rounds.filter((r) => r.courseId === id).map((r) => r.startedAt));
  const playable = all
    .map((item) => ({ item, at: lastPlayed(item.course.id) }))
    .sort((a, b) => b.at - a.at)
    .map(({ item }) => item);
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const chosen = playable.find((p) => p.course.id === optionsFor);
  const saved = useSavedCourses();
  const withoutHoles = useWithoutHoles();
  const [text, setText] = useState('');
  const { work, found } = useJob();
  const busy = !!work && 'doing' in work;
  // A failure he has seen isn't shown again next time.
  useEffect(() => () => void (isBusy() || setJob({ work: null })), []);
  const [jobs, setJobs] = useState(0);

  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);

  const run = async (doing: string, job: () => Promise<void>) => {
    if (isBusy()) return;
    // Starting anything else also stops a wait for GPS.
    setJobs((n) => n + 1);
    setJob({ work: { doing } });
    try {
      await job();
      setJob({ work: null });
    } catch (error) {
      setJob({ work: { failed: error instanceof CourseError ? error.message : "That didn't work. Nothing on your phone changed. Try again." } });
    }
  };
  const search = () =>
    run('Searching…', async () => {
      setJob({ found: await findByName(text.trim()) });
    });
  const download = (course: FoundCourse) =>
    run(`Downloading ${course.name}…`, async () => {
      // New map data can split a property up differently, which would take the map away mid-round.
      if (rounds.some((r) => r.finishedAt === null && r.courseId && propertyId(r.courseId) === course.id))
        throw new CourseError('You have a round going on this course. Finish it first, then update the map.');
      const got = await downloadCourse(course, Date.now());
      const before = saved.find((s) => s.id === got.id);
      if (before && mapOf(before).courses.length && !mapOf(got).courses.length)
        throw new CourseError(`The newest map of ${course.name} has lost its holes, so the one on your phone was kept.`);
      await saveCourse(got);
      setJob({ found: null });
      setText('');
      // He may have gone to another page while it downloaded, and shouldn't be pulled away from it.
      if (!coursesIn(got).length && here.current) onDraw(got.id);
    });
  const have = new Set(saved.map((s) => s.id));

  return (
    <section className="cp">
      {playable.length > 0 && !browse && <h2>Your courses</h2>}
      {playable.map((p) => (
        <CourseRow key={p.course.id} item={p} saved={saved.find((s) => s.id === propertyId(p.course.id))} browse={browse} onPick={onPick} onOptions={() => setOptionsFor(p.course.id)} />
      ))}
      {chosen && <CourseOptions key={chosen.course.id} item={chosen} onPick={onPick} onLook={onLook} onDraw={onDraw} onClose={() => setOptionsFor(null)} />}

      {withoutHoles.length > 0 && <h2>Not set up yet</h2>}
      {withoutHoles.map((s) => (
        <button key={s.id} className="btn item" onClick={() => onDraw(s.id)}>
          <span className="grow">
            {s.name}
            <small>Its holes aren't on the map. Place them on the satellite photo.</small>
          </span>
          <span className="cp-go">Set up</span>
        </button>
      ))}

      <h2>{playable.length ? 'Get another course' : 'Get a course map'}</h2>
      <p className="muted">Do this once on Wi-Fi or signal. After that the map and distances work without it. Satellite photos follow, so keep the app open until they're saved.</p>
      <NearMe
        key={jobs}
        busy={busy}
        onFind={(at) =>
          run('Looking for courses near you…', async () => {
            setJob({ found: await findNearby(at) });
          })
        }
      />
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          // Puts the keyboard away, so the results can be seen.
          (document.activeElement as HTMLElement | null)?.blur();
          if (text.trim() && !busy) void search();
        }}
      >
        <input
          type="search"
          enterKeyHint="search"
          placeholder="Or type a course name"
          aria-label="Course name"
          maxLength={80}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn cp-search" disabled={busy || !text.trim()}>
          Search
        </button>
      </form>
      {work && (
        <p className={'failed' in work ? 'notice' : 'muted'} role="status">
          {'failed' in work ? work.failed : work.doing}
        </p>
      )}
      {found && !found.length && !busy && <p className="notice">No courses found. Try the name and the town.</p>}
      {found && found.length > 0 && (
        <ul className="list">
          {found.slice(0, 15).map((c) => (
            <li key={c.id}>
              <button className="btn item" disabled={busy} onClick={() => void download(c)}>
                <span className="grow">
                  {c.name}
                  <small>
                    {[c.awayM !== null && `about ${Math.max(1, Math.round(c.awayM / 1609.344))} mi away`, c.place].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span>{have.has(c.id) ? 'Update' : 'Download'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="muted cp-credit">Course maps © OpenStreetMap contributors (openstreetmap.org/copyright). Photos: USDA and U.S. Geological Survey, taken from the air and often a few years old. Ground heights: Mapzen terrain tiles, U.S. Geological Survey 3DEP and others.</p>
    </section>
  );
}

function CourseRow({ item, saved, browse, onPick, onOptions }: { item: Playable; saved: SavedCourse | undefined; browse: boolean; onPick: Pick | null; onOptions: () => void }) {
  const { course, mapped, notes, warnings } = item;
  const count = course.holes.length;
  const photos = usePhotoProgress(saved);
  return (
    <div>
      <div className="row">
        <button className="btn item cp-play" onClick={() => (browse || !onPick ? onOptions() : onPick(course, teeFor(notes, count, count)))}>
          <span className="grow">
            {course.name}
            <small>
              {count} holes · par {course.holes.reduce((s, h) => s + h.par, 0)}
              {!mapped && ' · no map'}
            </small>
          </span>
          {browse ? <Icon name="next" /> : <span className="cp-go">Play</span>}
        </button>
        {!browse && (
          <button className="btn cp-options" aria-label={`Options for ${course.name}`} onClick={onOptions}>
            Options
          </button>
        )}
      </div>
      {photos.total > 0 && (
        <p className="cp-photos muted">
          {photos.done < photos.total
            ? photos.cantSave
              ? "Satellite photos couldn't be saved. Check that the phone has free space."
              : `Saving satellite photos, ${photos.done} of ${photos.total}`
            : photos.some
              ? 'Satellite photos saved'
              : 'No satellite photos here, so the map is drawn'}
        </p>
      )}
      {warnings.map((w) => (
        <p key={w} className="cp-warning">
          {w}
        </p>
      ))}
    </div>
  );
}

/** GPS only runs after this is tapped. */
function NearMe({ busy, onFind }: { busy: boolean; onFind: (at: { lat: number; lon: number }) => void }) {
  const [asked, setAsked] = useState(false);
  if (!asked)
    return (
      <button className="btn primary" disabled={busy} onClick={() => setAsked(true)}>
        Courses near me
      </button>
    );
  return (
    <Locate
      onFix={(at) => {
        setAsked(false);
        onFind(at);
      }}
      onCancel={() => setAsked(false)}
    />
  );
}

function Locate({ onFix, onCancel }: { onFix: (at: { lat: number; lon: number }) => void; onCancel: () => void }) {
  const { status, fix } = useGps();
  const [used, setUsed] = useState(false);
  // Any reading will do to list nearby courses.
  if (fix && !used) {
    setUsed(true);
    queueMicrotask(() => onFix({ lat: fix.lat, lon: fix.lon }));
  }
  return (
    <button className="btn" onClick={onCancel}>
      {status === 'denied' ? 'Location is off. Type the course name instead.' : status === 'unavailable' ? 'No GPS here. Type the course name instead.' : 'Finding you… tap to stop'}
    </button>
  );
}
