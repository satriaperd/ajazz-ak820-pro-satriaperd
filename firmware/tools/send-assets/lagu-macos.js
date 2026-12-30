// Dijalankan lagu.mjs lewat osascript. Menulis satu baris JSON setiap kali lagu, status, atau posisinya berubah.
// MediaRemote adalah bagian macOS yang tidak didokumentasikan Apple: pembaruan macOS bisa membuatnya berhenti bekerja.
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
  // Berhenti sendiri tiap 30 menit supaya memori tidak menumpuk; lagu.mjs menyalakannya lagi.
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
