/* The direct player must never be attached to a MediaElementAudioSourceNode. */
(function () {
  "use strict";

  var bands = [80, 180, 400, 1000, 3000, 8000];

  function RadioEQ(context, media, destination) {
    this.context = context;
    this.filters = bands.map(function (frequency) {
      var filter = context.createBiquadFilter();
      filter.type = "peaking";
      filter.frequency.value = frequency;
      filter.Q.value = 1.1;
      return filter;
    });
    this.meter = context.createAnalyser();
    this.meter.fftSize = 2048;
    this.samples = new Float32Array(this.meter.fftSize);
    this.source = window.RadioStream && media instanceof window.RadioStream ?
      media.attach(context) : context.createMediaElementSource(media);
    var tail = this.source;
    this.filters.forEach(function (filter) {
      tail.connect(filter);
      tail = filter;
    });
    tail.connect(this.meter);
    this.meter.connect(destination || context.destination);
  }

  RadioEQ.bands = bands;
  RadioEQ.prototype.apply = function (settings) {
    var now = this.context.currentTime;
    this.filters.forEach(function (filter, index) {
      var gain = settings.enabled ? settings.gains[index] : 0;
      filter.gain.setTargetAtTime(gain, now, 0.015);
    });
  };

  RadioEQ.prototype.peak = function () {
    this.meter.getFloatTimeDomainData(this.samples);
    var peak = 0;
    for (var i = 0; i < this.samples.length; i++) {
      peak = Math.max(peak, Math.abs(this.samples[i]));
    }
    return peak;
  };

  window.RadioEQ = RadioEQ;
})();
