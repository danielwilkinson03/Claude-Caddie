import { useEffect, useState } from 'react';
import { usePlayable, useSavedCourses, coursesIn, propertyId } from '../course/saved';
import { useList } from '../storage/store';
import type { LatLon } from '../types';
import './conditions.css';
import { areas, rainLine, readForecast, sunsetLine } from './outlook';
import type { Forecast, Line, Place } from './outlook';
import { WEATHER_LASTS_MS } from './playsLike';
import { isDue, TIMEOUT_MS, weatherAddress } from './weather';

const CHECK_MS = 20_000;
/** Home and one trip. More would push the courses down the page. */
const MOST_AREAS = 2;

/** Kept while the app is open, so going back and forth doesn't ask again. */
const got = new Map<string, Forecast>();

/** `failed` is true once the last try got nothing. */
function useForecast(at: LatLon): { forecast: Forecast | null; failed: boolean; now: number } {
  const url = weatherAddress(at, { hourly: 'precipitation_probability', forecast_hours: '8' });
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let lastTry = 0;
    let gone = false;
    const check = async () => {
      setNow(Date.now());
      if (!navigator.onLine || document.hidden || !isDue(got.get(url), lastTry, Date.now())) return;
      lastTry = Date.now();
      let forecast: Forecast | null = null;
      try {
        const reply = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (reply.ok) forecast = readForecast(await reply.json(), Date.now());
      } catch {
        // No signal. Tried again shortly.
      }
      if (forecast) got.set(url, forecast);
      if (gone) return;
      setFailed(!forecast);
      setNow(Date.now());
    };
    const back = () => {
      lastTry = 0;
      void check();
    };
    const look = () => void check();
    look();
    const timer = setInterval(look, CHECK_MS);
    window.addEventListener('online', back);
    window.addEventListener('offline', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      gone = true;
      clearInterval(timer);
      window.removeEventListener('online', back);
      window.removeEventListener('offline', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, [url]);
  const latest = got.get(url);
  return { forecast: latest && now - latest.at <= WEATHER_LASTS_MS ? latest : null, failed, now };
}

const unknown = (detail: string): Line => ({ text: 'Rain unknown', detail, warn: false });

function Area({ place }: { place: Place }) {
  const { forecast, failed, now } = useForecast(place.at);
  const known = forecast && rainLine(forecast, now);
  const rain =
    known ??
    (!navigator.onLine
      ? unknown('No connection to check the forecast')
      : failed || forecast
        ? unknown("Couldn't get the forecast")
        : { text: 'Checking for rain…', detail: 'Asking for the forecast', warn: false });
  const age = known ? Math.max(0, Math.round((now - forecast.at) / 60_000)) : 0;
  const sunset = sunsetLine(place.at, now);
  return (
    <section className="panel outlook" aria-label={`Rain and sunset at ${place.name}`}>
      <h2>{place.name}</h2>
      <Words line={rain} className="ol-rain" />
      {sunset && <Words line={sunset} />}
      <small>
        Times are in your phone's time zone. Rain chances from{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
          Open-Meteo
        </a>
        {age ? `, ${age} min ago` : ''}. They can't warn you about lightning.
      </small>
    </section>
  );
}

function Words({ line, className = '' }: { line: Line; className?: string }) {
  return (
    <p className={`${className} ${line.warn ? 'ol-warn' : ''}`}>
      <b>{line.text}</b>
      <span>{line.detail}</span>
    </p>
  );
}

/** Whether rain or dark would catch a round started now. For before a round only, and nothing until a course has a position. */
export function StartOutlook() {
  const saved = useSavedCourses();
  const playable = usePlayable();
  const rounds = useList('rounds');
  const places = playable.flatMap(({ course, notes }): Place[] => {
    const map = saved.find((s) => s.id === propertyId(course.id));
    const drawn = map && coursesIn(map).find((c) => c.id === course.id)?.holes.find((h) => h.line)?.line?.[0];
    const at = drawn ?? Object.values(notes?.greens ?? {})[0];
    const played = rounds.filter((r) => r.courseId === course.id).map((r) => r.startedAt);
    return at ? [{ name: course.name, at, used: Math.max(map?.downloadedAt ?? 0, ...played) }] : [];
  });
  return areas(places, MOST_AREAS).map((place) => <Area key={`${place.at.lat},${place.at.lon}`} place={place} />);
}
