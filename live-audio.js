/* Live MP3 / ADTS input for iOS, where an <audio> stream can feed
   silence to MediaElementAudioSourceNode. Only browser-readable streams. */
(function () {
  "use strict";

  function header(bytes, i) {
    if (i + 7 > bytes.length || bytes[i] !== 255) return null;
    var b = bytes[i + 1], c = bytes[i + 2], d = bytes[i + 3];
    if ((b & 0xf6) === 0xf0) {
      var rate = [96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000,7350][(c >> 2) & 15];
      var size = ((d & 3) << 11) | (bytes[i+4] << 3) | (bytes[i+5] >> 5);
      if (rate && size >= 7) return {size: size, rate: rate, samples: 1024 * (1 + (bytes[i+6] & 3)), type: "aac"};
      return null;
    }
    if ((b & 0xe6) !== 0xe2) return null;
    var version = (b >> 3) & 3;
    if (version === 1) return null;
    var hz = [44100,48000,32000][(c >> 2) & 3] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    var kbps = (version === 3 ? [0,32,40,48,56,64,80,96,112,128,160,192,224,256,320] :
      [0,8,16,24,32,40,48,56,64,80,96,112,128,144,160])[c >> 4];
    if (!hz || !kbps) return null;
    var samples = version === 3 ? 1152 : 576;
    return {size: Math.floor(samples * 125 * kbps / hz) + ((c >> 1) & 1), rate: hz, samples: samples, type: "mp3"};
  }

  function join(parts) {
    var bytes = new Uint8Array(parts.reduce(function (n, part) { return n + part.length; }, 0));
    var offset = 0;
    for (var part of parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    return bytes;
  }

  class RadioStream extends EventTarget {
    constructor() {
      super();
      this.dataset = {};
      this.paused = true;
      this.src = "";
      this.error = null;
      this.nodes = new Set();
      this.level = 1;
    }

    attach(context) {
      this.ctx = context;
      this.output = context.createGain();
      this.volume = this.level;
      return this.output;
    }

    set volume(value) {
      this.level = value;
      if (this.output) this.output.gain.setTargetAtTime(value, this.ctx.currentTime, 0.008);
    }
    get volume() { return this.level; }
    removeAttribute(key) { if (key === "src") this.src = ""; }
    load() { this.error = null; }

    pause() {
      if (this.paused) return;
      this.paused = true;
      this.controller.abort();
      clearTimeout(this.watchdog);
      for (var node of this.nodes) {
        node.onended = null;
        node.stop();
        node.disconnect();
      }
      this.nodes.clear();
      this.dispatchEvent(new Event("pause"));
    }

    play() {
      if (!this.paused) return Promise.resolve();
      this.controller = new AbortController();
      this.paused = false;
      this.error = null;
      this.dispatchEvent(new Event("play"));
      var signal = this.controller.signal;
      this.read(signal).catch(error => {
        if (signal.aborted) return;
        this.error = error;
        this.dispatchEvent(new Event("error"));
      });
      return Promise.resolve();
    }

    async read(signal) {
      var response = await fetch(this.src, {mode:"cors", credentials:"omit", cache:"no-store", signal:signal})
        .catch(function () { throw Error("stream"); });
      if (!response.ok || !response.body) throw Error("stream");
      var reader = response.body.getReader();
      var pending = new Uint8Array(0), frames = [], skipped = 0, keep = 0;
      var format, decoder, count, next = 0;
      // Retain earlier frames for the MP3 bit reservoir and filter history.
      // Decode a few frames past each cut to discard end padding as well.
      var history = 16, guard = 4;
      while (!signal.aborted) {
        var chunk = await reader.read();
        if (signal.aborted) return;
        if (chunk.done) throw Error("end");
        var data = join([pending, chunk.value]);
        var pos = 0;
        while (pos + 7 <= data.length) {
          var h = header(data, pos);
          if (h && pos + h.size + 7 > data.length) break;
          var following = h && header(data, pos + h.size);
          if (!following || h.type !== following.type || h.rate !== following.rate) {
            if (++skipped > 65536) throw Error("format");
            pos++;
            continue;
          }
          if (!format) {
            format = h;
            count = Math.ceil(h.rate / h.samples);
            // Decode at the original rate so every cut is sample-aligned.
            decoder = this.ctx.sampleRate === h.rate ? this.ctx :
              new OfflineAudioContext(2, 1, h.rate);
          }
          if (format.rate !== h.rate || format.samples !== h.samples || format.type !== h.type) throw Error("format");
          frames.push(data.slice(pos, pos + h.size));
          pos += h.size;
          if (frames.length < count + keep + guard) continue;
          // Bound queued audio even if a server bursts or iOS interrupts playback.
          while (!signal.aborted && next > this.ctx.currentTime + 4) {
            await new Promise(resolve => setTimeout(resolve, 200));
          }
          if (signal.aborted) return;
          var decoded = await decoder.decodeAudioData(join(frames).buffer);
          if (signal.aborted) return;
          var duration = count * h.samples / h.rate;
          var offset = keep * h.samples / h.rate;
          if (decoded.duration + 0.0001 < offset + duration) throw Error("short decode");
          let source = this.ctx.createBufferSource();
          source.buffer = decoded;
          source.connect(this.output);
          this.nodes.add(source);
          source.onended = () => {
            this.nodes.delete(source);
            source.disconnect();
          };
          var first = !next;
          if (next < this.ctx.currentTime + 0.015) next = this.ctx.currentTime + (first ? 0.65 : 0.4);
          source.start(next, offset, duration);
          next += duration;
          clearTimeout(this.watchdog);
          this.watchdog = setTimeout(() => {
            if (!signal.aborted) {
              this.error = Error("timeout");
              this.dispatchEvent(new Event("error"));
            }
          }, 12000);
          if (first) this.dispatchEvent(new Event("playing"));
          frames = frames.slice(count + keep - history);
          keep = history;
        }
        pending = data.slice(pos);
      }
    }
  }

  window.RadioStream = RadioStream;
})();
