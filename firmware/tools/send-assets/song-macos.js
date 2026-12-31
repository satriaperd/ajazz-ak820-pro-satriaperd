// Started by song.mjs through osascript. Writes one line of JSON whenever the song, its state or its position changes.
// MediaRemote is a part of macOS that Apple doesn't document: an update of macOS can make it stop working.
ObjC.import('Foundation');
$.NSBundle.bundleWithPath('/System/Library/PrivateFrameworks/MediaRemote.framework/').load;
const Request = $.NSClassFromString('MRNowPlayingRequest');
const out = $.NSFileHandle.fileHandleWithStandardOutput;
const KEY = 'kMRMediaRemoteNowPlayingInfo';

function now() {
  const item = Request.localNowPlayingItem;
  const info = item.isNil() ? item : item.nowPlayingInfo;
  if (info.isNil()) return { playing: false };
  const get = (name) => { const v = info.valueForKey(KEY + name); return v.isNil() ? null : ObjC.unwrap(v); };
  const rate = get('PlaybackRate') || 0;
  const stamp = info.valueForKey(KEY + 'Timestamp');
  const age = stamp.isNil() ? 0 : Math.max(0, -stamp.timeIntervalSinceNow);
  return {
    playing: Boolean(Request.localIsPlaying) && rate > 0,
    title: String(get('Title') || ''), artist: String(get('Artist') || ''),
    duration: get('Duration') || 0, position: (get('ElapsedTime') || 0) + age * rate,
  };
}

function run() {
  let last = '', start = 0;
  // Ends itself every 30 minutes so memory doesn't pile up; song.mjs starts it again.
  for (let turn = 0; turn < 1800; turn++) {
    const song = now();
    const key = JSON.stringify([song.playing, song.title, song.artist, Math.round(song.duration || 0)]);
    const began = Date.now() / 1000 - (song.position || 0);
    if (key !== last || (song.playing && Math.abs(began - start) > 1.5)) {
      last = key; start = began;
      out.writeData($(JSON.stringify(song) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
    }
    delay(1);
  }
}
