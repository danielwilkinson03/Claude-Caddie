import { useRef, useState } from 'react';
import { useHeightDownloads } from '../conditions/elevation';
import { useGps } from '../gps/gps';
import { useList } from '../storage/store';
import type { CourseSummary, TeeRating } from '../types';
import './course.css';
import { CourseError, downloadCourse, findByName, findNearby } from './download';
import { CourseOptions } from './CourseOptions';
import type { FoundCourse, SavedCourse } from './download';
import { teeFor } from './notes';
import { usePhotoProgress } from './photos';
import { propertyId, saveCourse, usePlayable, useSavedCourses } from './saved';
import type { Playable } from './saved';

type Work = { doing: string } | { failed: string } | null;

/** Starts a round. The course's holes are the ones to play, in playing order. */
export type Pick = (course: CourseSummary, tee: TeeRating | null) => void;

/** With `preview`, picking a course is for looking at its map, so courses without one are left out. */
export function CoursePicker({ onPick, preview = false }: { onPick: Pick; preview?: boolean }) {
  const all = usePlayable();
  const playable = preview ? all.filter((p) => p.mapped) : all;
  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const chosen = playable.find((p) => p.course.id === optionsFor);
  const saved = useSavedCourses();
  useHeightDownloads(saved);
  const [text, setText] = useState('');
  const [found, setFound] = useState<FoundCourse[] | null>(null);
  const [work, setWork] = useState<Work>(null);
  const busy = !!work && 'doing' in work;

  const running = useRef(false);
  const [jobs, setJobs] = useState(0);
  const rounds = useList('rounds');

  const run = async (doing: string, job: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    // Starting anything else also stops a wait for GPS.
    setJobs((n) => n + 1);
    setWork({ doing });
    try {
      await job();
      setWork(null);
    } catch (error) {
      setWork({ failed: error instanceof CourseError ? error.message : "That didn't work. Nothing on your phone changed. Try again." });
    } finally {
      running.current = false;
    }
  };
  const search = () =>
    run('Searching…', async () => {
      setFound(await findByName(text.trim()));
    });
  const download = (course: FoundCourse) =>
    run(`Downloading ${course.name}…`, async () => {
      // New map data can split a property up differently, which would take the map away mid-round.
      if (rounds.some((r) => r.finishedAt === null && r.courseId && propertyId(r.courseId) === course.id))
        throw new CourseError('You have a round going on this course. Finish it first, then update the map.');
      await saveCourse(await downloadCourse(course, Date.now()));
      setFound(null);
      setText('');
    });
  const have = new Set(saved.map((s) => s.id));

  return (
    <section className="cp">
      {playable.length > 0 && <h2>Your courses</h2>}
      {playable.map((p) => (
        <CourseRow key={p.course.id} item={p} saved={saved.find((s) => s.id === propertyId(p.course.id))} preview={preview} onPick={onPick} onOptions={() => setOptionsFor(p.course.id)} />
      ))}
      {chosen && <CourseOptions key={chosen.course.id} item={chosen} onPick={onPick} onClose={() => setOptionsFor(null)} />}

      <h2>{playable.length ? 'Get another course' : 'Get a course map'}</h2>
      <p className="muted">Do this once on Wi-Fi or signal. After that the map and distances work without it. Satellite photos follow, so keep the app open until they're saved.</p>
      <NearMe
        key={jobs}
        busy={busy}
        onFind={(at) =>
          run('Looking for courses near you…', async () => {
            setFound(await findNearby(at));
          })
        }
      />
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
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
        <button className="btn cp-go" disabled={busy || !text.trim()}>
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

function CourseRow({ item, saved, preview, onPick, onOptions }: { item: Playable; saved: SavedCourse | undefined; preview: boolean; onPick: Pick; onOptions: () => void }) {
  const { course, mapped, notes, warnings } = item;
  const count = course.holes.length;
  const photos = usePhotoProgress(saved);
  return (
    <div>
      <div className="row">
        <button className="btn item cp-play" onClick={() => onPick(course, teeFor(notes, count, count))}>
          <span className="grow">
            {course.name}
            <small>
              {count} holes · par {course.holes.reduce((s, h) => s + h.par, 0)}
              {!mapped && ' · no map'}
            </small>
          </span>
          <span>{preview ? 'View' : 'Play'}</span>
        </button>
        {!preview && (
          <button className="btn cp-options" aria-label={`Options for ${course.name}`} onClick={onOptions}>
            Options
          </button>
        )}
      </div>
      {photos.total > 0 && (
        <p className="cp-photos muted">
          {photos.done < photos.total
            ? `Saving satellite photos, ${photos.done} of ${photos.total}`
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
