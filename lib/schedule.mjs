// Spreads posts across days in Central time: `count` posts a day, `interval` minutes apart, from `start` (HH:MM) on `date`.
export function schedulePosts(posts, {date, time, count, interval}) {
  const [hour, minute] = time.split(':').map(Number);
  const startMinute = hour * 60 + minute;
  if (startMinute + (Math.min(count, posts.length) - 1) * interval >= 1440) throw new Error('Adjust the schedule so each day’s posts fit before midnight.');
  return posts.map((post, index) => {
    const day = new Date(date + 'T00:00:00Z');
    day.setUTCDate(day.getUTCDate() + Math.floor(index / count));
    const minutes = startMinute + (index % count) * interval;
    const at = [Math.floor(minutes / 60), minutes % 60].map(v => String(v).padStart(2, '0')).join(':');
    return {...post, date: day.toISOString().slice(0, 10), time: at};
  });
}
// Converts a Central wall-clock date and time to a UTC Date, handling daylight saving.
export function centralToUtc(date, time) {
  const guess = new Date(`${date}T${time}:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/Chicago', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).formatToParts(guess).map(p => [p.type, p.value]));
  const asCentral = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess.getTime() + (guess.getTime() - asCentral));
}
