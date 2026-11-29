import {test} from 'node:test';
import assert from 'node:assert/strict';
import {channelAnalytics, reportingRange, YOUTUBE_SCOPES, youtubeError} from '../youtube-analytics.js';

const report = (columns, values) => ({data:{columnHeaders:columns.map(name => ({name})), rows:values}});
test('reporting dates follow completed Pacific days across a UTC year boundary', () => {
  assert.deepEqual(reportingRange(7, new Date('2027-01-01T01:00:00Z')), {startDate:'2026-12-24', endDate:'2026-12-30', days:7, timezone:'America/Los_Angeles'});
  assert.throws(() => reportingRange(1000), RangeError);
});
test('combines Data API channel/video details with Analytics totals without averaging daily averages', async () => {
  const queries = [];
  const youtube = {
    channels:{list:async args => {assert.equal(args.mine,true);return {data:{items:[{id:'UCfixture',snippet:{title:'Fixture channel'},statistics:{subscriberCount:'42',viewCount:'1234',videoCount:'6'}}]}};}},
    videos:{list:async args => {assert.deepEqual(args.id,['video_fixture']);return {data:{items:[{id:'video_fixture',snippet:{title:'Fixture video'}}]}};}},
  };
  const analytics = {reports:{query:async args => {
    queries.push(args);
    if(args.dimensions==='video')return report(['video','estimatedMinutesWatched','views'],[['video_fixture',120,20]]);
    if(args.dimensions==='day')return report(['day','views','estimatedMinutesWatched','averageViewDuration'],[['2026-11-26',20,120,100],['2026-11-27',80,480,20]]);
    return report(['views','estimatedMinutesWatched','averageViewDuration','subscribersGained','subscribersLost','likes','comments'],[[100,600,55,8,2,11,4]]);
  }}};
  const result=await channelAnalytics({youtube,analytics,days:7,now:new Date('2026-11-29T10:00:00Z')});
  assert.equal(result.channel.subscribers,42);
  assert.equal(result.totals.watchHours,10);
  assert.equal(result.totals.averageViewSeconds,55);
  assert.equal(result.totals.netSubscribers,6);
  assert.equal(result.topVideos[0].title,'Fixture video');
  assert.equal(result.topVideos[0].views,20);
  assert.equal(result.daily[1].watchHours,8);
  assert.equal(result.lastReportedDate,'2026-11-27');
  assert.ok(queries.every(query=>query.ids==='channel==UCfixture'));
});
test('empty reports and hidden subscriber counts do not invent channel data', async () => {
  const result=await channelAnalytics({
    youtube:{channels:{list:async()=>({data:{items:[{id:'UCfixture',statistics:{hiddenSubscriberCount:true}}]}})},videos:{list:async()=>{throw Error('No video lookup is needed for empty reports');}}},
    analytics:{reports:{query:async()=>({data:{}})}},
  });
  assert.equal(result.channel.subscribers,null);
  assert.equal(result.hasData,false);
  assert.deepEqual(result.daily,[]);
  assert.deepEqual(result.topVideos,[]);
  assert.equal(result.totals.views,0);
});
test('OAuth requests both APIs and maps failures to useful reconnect/enable/quota messages', () => {
  assert.ok(YOUTUBE_SCOPES.includes('https://www.googleapis.com/auth/yt-analytics.readonly'));
  assert.ok(YOUTUBE_SCOPES.includes('https://www.googleapis.com/auth/youtube.readonly'));
  assert.ok(YOUTUBE_SCOPES.includes('https://www.googleapis.com/auth/youtube.upload'));
  assert.equal(youtubeError({response:{status:403,data:{error:{errors:[{reason:'quotaExceeded'}]}}}}).status,429);
  assert.equal(youtubeError({response:{status:403,data:{error:{errors:[{reason:'accessNotConfigured'}]}}}}).status,503);
  assert.equal(youtubeError({response:{status:403}}).reconnectRequired,true);
  assert.equal(youtubeError({response:{status:401}}).reconnectRequired,true);
  assert.equal(youtubeError({message:'sensitive upstream details'}).error.includes('sensitive'),false);
});
