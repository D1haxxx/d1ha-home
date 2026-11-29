export const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];

export function reportingRange(days = 28, now = new Date()) {
  if (![7, 28, 90].includes(days)) throw new RangeError('Choose 7, 28, or 90 days.');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const end = new Date(today + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { startDate: start.toISOString().slice(0, 10), endDate: end.toISOString().slice(0, 10), days, timezone: 'America/Los_Angeles' };
}

function rows(report) {
  return (report?.rows || []).map(row => Object.fromEntries((report.columnHeaders || []).map((header, i) => [header.name, row[i]])));
}
const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;

export async function channelAnalytics({ youtube, analytics, days = 28, now }) {
  const range = reportingRange(days, now);
  const { data: channels } = await youtube.channels.list({ part: ['snippet', 'statistics'], mine: true });
  const channel = channels.items?.[0];
  if (!channel) throw Object.assign(new Error('No YouTube channel was found. Reconnect with the Google account that owns your channel.'), { status: 404, safe: true });
  const base = { ids: 'channel==' + channel.id, startDate: range.startDate, endDate: range.endDate };
  const metrics = 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments';
  const [summary, daily, top] = await Promise.all([
    analytics.reports.query({ ...base, metrics }),
    analytics.reports.query({ ...base, metrics, dimensions: 'day', sort: 'day' }),
    analytics.reports.query({ ...base, metrics: 'views,estimatedMinutesWatched,averageViewDuration', dimensions: 'video', sort: '-views', maxResults: 5 }),
  ]);
  const totals = rows(summary.data)[0] || {};
  const dailyRows = rows(daily.data);
  const topRows = rows(top.data);
  let titles = new Map();
  if (topRows.length) {
    const { data } = await youtube.videos.list({ part: ['snippet'], id: topRows.map(row => row.video) });
    titles = new Map((data.items || []).map(video => [video.id, video.snippet?.title]));
  }
  return {
    range,
    channel: {
      id: channel.id, title: channel.snippet?.title || 'Your channel',
      subscribers: channel.statistics?.hiddenSubscriberCount || channel.statistics?.subscriberCount == null ? null : number(channel.statistics.subscriberCount),
      totalViews: number(channel.statistics?.viewCount), videoCount: number(channel.statistics?.videoCount),
    },
    totals: {
      views: number(totals.views), watchHours: number(totals.estimatedMinutesWatched) / 60,
      averageViewSeconds: number(totals.averageViewDuration),
      subscribersGained: number(totals.subscribersGained), subscribersLost: number(totals.subscribersLost),
      netSubscribers: number(totals.subscribersGained) - number(totals.subscribersLost),
      likes: number(totals.likes), comments: number(totals.comments),
    },
    daily: dailyRows.map(row => ({ date: row.day, views: number(row.views), watchHours: number(row.estimatedMinutesWatched) / 60 })),
    topVideos: topRows.map(row => ({ id: row.video, title: titles.get(row.video) || row.video, views: number(row.views), watchHours: number(row.estimatedMinutesWatched) / 60 })),
    hasData: rows(summary.data).length > 0,
    lastReportedDate: dailyRows.at(-1)?.day || null,
  };
}

export function youtubeError(error) {
  if (error.safe && error.status) return { status: error.status, error: error.message };
  const status = Number(error.response?.status || error.code);
  const reason = error.response?.data?.error?.errors?.[0]?.reason;
  if (status === 401 || error.response?.data?.error === 'invalid_grant') return { status: 401, reconnectRequired: true, error: 'Your YouTube connection has expired. Reconnect in Settings.' };
  if (['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(reason) || status === 429) return { status: 429, error: 'YouTube API quota is temporarily exhausted. Try again later.' };
  if (reason === 'accessNotConfigured' || error.response?.data?.error?.details?.some(item => item.reason === 'SERVICE_DISABLED')) return { status: 503, error: 'Enable YouTube Analytics API and YouTube Data API v3 in the Google Cloud project used by your OAuth client.' };
  if (status === 403) return { status: 403, reconnectRequired: true, error: 'YouTube denied access. Enable both APIs, then reconnect in Settings and grant channel and Analytics access using the channel owner account.' };
  return { status: 502, error: 'YouTube Analytics could not load. Please try again.' };
}
