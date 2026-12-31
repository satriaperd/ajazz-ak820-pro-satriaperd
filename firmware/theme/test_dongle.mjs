// The real song sender (dongle.mjs, song-packets.mjs) against the firmware's real receiver (raw81.c, display_set_title).
//   node test_dongle.mjs <keyboard folder> <temporary folder>     (test.sh does this)
import assert from 'node:assert/strict'; import { execFileSync } from 'node:child_process'; import { readFileSync, writeFileSync } from 'node:fs';
import { DongleLink, receipt, STATUS, wrap } from '../tools/send-assets/dongle.mjs';
import { DONGLE_PART, linePackets, plain, playbackPacket, stopPackets, titlePackets } from '../tools/send-assets/song-packets.mjs';
const [kb, tmp] = process.argv.slice(2);
const display = readFileSync(`${kb}/graphics/display.c`, 'utf8');
/** The real source from text a up to text b. */
const cut = (a, b) => { const i = display.indexOf(a); assert.ok(i >= 0); return display.slice(i, display.indexOf(b, i)); };
writeFileSync(`${tmp}/dongle.c`, `#include <stdio.h>
#include <string.h>
#include "bluetooth/raw81.h"
#include "graphics/theme.h"
${cut('static char song_title', 'static void set_playback(')}
${cut('void display_set_title(', 'void display_set_playback(')}
int main(void) {
    raw81_rx_t rx; raw81_init(&rx); char line[80]; uint32_t now = 1000000;
    while (fgets(line, sizeof line, stdin)) {
        uint8_t f[34] = {0x81}, sum = 0x81, out[32]; unsigned v; raw81_feed_t fed = 0;
        for (int i = 0; i < 32; i++) { sscanf(line + i * 2, "%2x", &v); f[1 + i] = (uint8_t)v; sum += (uint8_t)v; }
        f[33] = sum; now += 100;
        for (int i = 0; i < 34; i++) fed = raw81_byte(&rx, f[i], 10);
        raw81_verdict_t r = fed == RAW81_FRAME ? raw81_commit(&rx, false, 20, 1000, now, 187500) : 99;
        uint8_t buf[32] = {0}, st = r == RAW81_V_OK ? 0 : r == RAW81_V_FORBIDDEN ? 2 : r == RAW81_V_STALE ? 3 : r == RAW81_V_BUSY ? 4 : 1;
        if (!st) {
            memcpy(buf, rx.inner, RAW81_INNER); raw81_admit(&rx, rx.c_session, rx.c_seq, now);
            if (buf[1] == 0x12 && buf[2] == 5) display_set_title(buf[3], buf[4], (const char *)&buf[5], 27);
        }
        raw81_receipt(out, rx.c_session, rx.c_seq, st, rx.last_seq, st ? NULL : buf);
        for (int i = 0; i < 32; i++) printf("%02x", out[i]);
        printf(" "); for (int i = 0; i < 26; i++) printf("%02x", buf[i]);
        printf(" %s\\n", song_title);
    }
}
`);
execFileSync('cc', ['-std=gnu11', '-g', '-O1', '-Wall', '-fsanitize=address,undefined', `-I${kb}`, `${tmp}/dongle.c`, `${kb}/bluetooth/raw81.c`, '-o', `${tmp}/dongle`], { stdio: 'inherit' });
const run = (frames) => execFileSync(`${tmp}/dongle`, { input: frames.map((f) => Buffer.from(f).toString('hex') + '\n').join(''), maxBuffer: 1e8 }).toString().split('\n').slice(0, -1).map((l) => {
  const [r, inner] = l.split(' '); return { got: receipt(Buffer.from(r, 'hex')), inner, title: l.slice(65 + 52 + 1) };
});

// Random titles, sent the way the real program does.
const frames = [], want = [];
const link = new DongleLink({ write: (f) => frames.push(f), read: () => { // answers "received", so the sender moves on
  const f = frames.at(-1), out = new Uint8Array(32); out.set([0xc7, f[1], f[2], f[3]]); return sign(out); }, wait() {} });
function sign(out) { let c = 0xffff; for (const b of out.subarray(0, 9)) { c ^= b << 8; for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff; } out[9] = c >> 8; out[10] = c & 255; return out; }
const push = (p, title) => { assert.equal(link.send(p), true); want.push([p, title]); };
for (let n = 0; n < 4000; n++) {
  const title = Array.from({ length: 1 + Math.floor(Math.random() * 60) }, () => String.fromCharCode(33 + Math.floor(Math.random() * 94))).join('') + 'a';
  const parts = titlePackets({ title }, DONGLE_PART);
  parts.forEach((p, i) => push(p, i === parts.length - 1 ? plain(title) : null));
  push(playbackPacket(n * 7, n * 13), plain(title));
  if (n % 50 === 0) for (const p of [...linePackets({ title, artist: title }), ...stopPackets()]) push(p, plain(title));
}
const back = run(frames);
assert.equal(back.length, frames.length);
back.forEach((b, i) => {
  assert.equal(b.got.status, STATUS.ok); assert.equal(b.inner, Buffer.from(want[i][0].subarray(0, 26)).toString('hex'));
  if (want[i][1] !== null) assert.equal(b.title, want[i][1]);
});
assert.ok(frames.every((f) => ![0x5a, 0x5b, 0x5c, 0x61].some((bad) => f.includes(bad))));

// Commands that aren't allowed, old numbers, another session and damaged packets are refused.
const cmd = (...b) => { const p = new Uint8Array(32); p.set(b); return p; }, ok = playbackPacket(1, 2);
const bent = wrap(ok, 9, 14); bent[20] ^= 1;
assert.deepEqual(run([wrap(ok, 9, 10), wrap(cmd(7, 0x12, 6), 9, 11), wrap(cmd(7, 0x13, 0x10, 9, 1, 0), 9, 12), wrap(ok, 9, 10), wrap(ok, 8, 13), bent]).map((b) => b.got.status),
  [STATUS.ok, STATUS.forbidden, STATUS.forbidden, STATUS.stale, STATUS.busy, STATUS.badCrc]);
console.log(`dongle: ${frames.length} packets received by the firmware, titles whole`);
