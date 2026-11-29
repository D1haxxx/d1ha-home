import React, {useEffect, useState} from 'react';
import {BarChart3, Youtube} from 'lucide-react';

const count = value => new Intl.NumberFormat('en-GB', {maximumFractionDigits: 0}).format(value);
const hours = value => new Intl.NumberFormat('en-GB', {maximumFractionDigits: 1}).format(value);
const duration = value => `${Math.floor(value / 60)}m ${Math.round(value % 60)}s`;
const dateLabel = value => new Date(value + 'T12:00:00Z').toLocaleDateString('en-GB', {day:'numeric', month:'short'});

export default function YouTubeAnalytics({token, onSettings}) {
  const [days, setDays] = useState(28);
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(null); setReport(null);
    fetch(`/api/youtube/analytics?days=${days}`, {headers:{Authorization:'Bearer ' + token}, signal:controller.signal})
      .then(async response => { const data = await response.json(); if (!response.ok) throw data; return data; })
      .then(setReport)
      .catch(error => {if (!controller.signal.aborted) setError(error.error || 'Could not load YouTube Analytics. Try again.');})
      .finally(() => {if (!controller.signal.aborted) setLoading(false);});
    return () => controller.abort();
  }, [token, days, refresh]);
  const maximum = Math.max(1, ...(report?.daily || []).map(day => day.views));
  return <section className="analytics-page">
    <header className="page-title analytics-heading"><div><div className="eyebrow muted">YOUR CHANNEL · REAL YOUTUBE DATA</div><h1>Analytics</h1><p>Channel details from YouTube Data API v3 and performance from YouTube Analytics.</p></div><div className="analytics-controls"><label>Period<select value={days} onChange={event => setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={28}>Last 28 days</option><option value={90}>Last 90 days</option></select></label><button className="secondary" disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button></div></header>
    {loading && <div className="panel analytics-state" role="status"><BarChart3 size={26}/><h2>Loading your channel report…</h2></div>}
    {error && <div className="panel analytics-state" role="alert"><Youtube size={28}/><h2>Analytics needs attention</h2><p>{error}</p><button className="secondary" onClick={onSettings}>Open connection settings</button></div>}
    {report && <>
      <section className="panel analytics-channel"><div><h2>{report.channel.title}</h2><p>{report.channel.subscribers === null ? 'Subscriber count hidden' : count(report.channel.subscribers) + ' subscribers'} · {count(report.channel.videoCount)} videos · {count(report.channel.totalViews)} lifetime views</p></div><a href={`https://www.youtube.com/channel/${report.channel.id}`} target="_blank" rel="noreferrer">View channel ↗</a></section>
      <p className="analytics-period">{dateLabel(report.range.startDate)} – {dateLabel(report.range.endDate)} · YouTube reporting dates use Pacific Time.{report.lastReportedDate && ` Latest reported day: ${dateLabel(report.lastReportedDate)}.`} Reports can be delayed.</p>
      {!report.hasData && <p className="notice">YouTube has no Analytics data available for this period yet. Try a longer period or check again later.</p>}
      <div className="analytics-metrics">{[['Views', count(report.totals.views)], ['Watch hours', hours(report.totals.watchHours)], ['Average view duration', duration(report.totals.averageViewSeconds)], ['Net subscribers', count(report.totals.netSubscribers)]].map(([label, value]) => <div className="panel analytics-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <div className="panel analytics-chart"><header><h2>Daily views</h2><span>{count(report.totals.likes)} likes · {count(report.totals.comments)} comments</span></header>{report.daily.length ? <><div className="analytics-bars" role="img" aria-label={`Daily views from ${report.range.startDate} to ${report.range.endDate}. Exact values are in the daily figures table below.`}>{report.daily.map(day => <div key={day.date} className="analytics-bar-column"><div className="analytics-bar" style={{height:`${Math.max(1, day.views / maximum * 100)}%`}} title={`${day.date}: ${count(day.views)} views`}/></div>)}</div><div className="analytics-chart-labels"><span>{dateLabel(report.daily[0].date)}</span><span>{count(maximum)} peak daily views</span><span>{dateLabel(report.daily.at(-1).date)}</span></div><details><summary>Daily figures</summary><div className="analytics-table-wrap"><table><thead><tr><th>Date</th><th>Views</th><th>Watch hours</th></tr></thead><tbody>{report.daily.map(day => <tr key={day.date}><td>{day.date}</td><td>{count(day.views)}</td><td>{hours(day.watchHours)}</td></tr>)}</tbody></table></div></details></> : <p className="fine-print">No daily figures are available yet.</p>}</div>
      <div className="panel analytics-top"><h2>Top videos in this period</h2>{report.topVideos.length ? <div className="analytics-table-wrap"><table><thead><tr><th>Video</th><th>Views</th><th>Watch hours</th></tr></thead><tbody>{report.topVideos.map(video => <tr key={video.id}><td><a href={`https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`} target="_blank" rel="noreferrer">{video.title}</a></td><td>{count(video.views)}</td><td>{hours(video.watchHours)}</td></tr>)}</tbody></table></div> : <p className="fine-print">No ranked videos are available yet.</p>}</div>
    </>}
  </section>;
}
