// Episode page: the transcript follows the voice, a word plays from its own moment, and the address
// bar carries the place (#ep7, or #ep7-35 for 35 seconds in). One episode plays at a time.
(function (root) {
  'use strict';
  /** "#ep7-35" -> {ep: 'ep7', at: 35}; anything else -> null. */
  function place(hash) {
    var m = /^#(ep\d+)(?:-(\d+))?$/.exec(hash || '');
    return m ? { ep: m[1], at: m[2] ? Number(m[2]) : 0 } : null;
  }
  /** Index of the last start time that is not after `ms`, or -1. `starts` is ascending. */
  function wordAt(starts, ms) {
    var lo = 0, hi = starts.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (starts[mid] <= ms) lo = mid + 1; else hi = mid; }
    return lo - 1;
  }
  root.OpenPodcastPlayer = { place: place, wordAt: wordAt };

  var doc = root.document;
  if (!doc || !doc.querySelectorAll) return;
  var players = [].slice.call(doc.querySelectorAll('.ep audio'));

  players.forEach(function (audio) {
    var ep = audio.closest('.ep');
    var words = [].slice.call(ep.querySelectorAll('b[data-t]'));
    var starts = words.map(function (w) { return Number(w.dataset.t); });
    var on = -1;
    function follow() {
      var i = wordAt(starts, audio.currentTime * 1000);
      if (i === on) return;
      if (words[on]) words[on].classList.remove('on');
      if (words[i]) words[i].classList.add('on');
      on = i;
    }
    function tick() { follow(); if (!audio.paused && !audio.ended) root.requestAnimationFrame(tick); }
    audio.addEventListener('play', function () {
      players.forEach(function (p) { if (p !== audio) p.pause(); });
      tick();
    });
    audio.addEventListener('seeked', follow);
    audio.addEventListener('error', function () { ep.querySelector('.fail').hidden = false; });
    ep.addEventListener('click', function (ev) {
      var w = ev.target.closest('b[data-t]');
      if (!w || String(root.getSelection && root.getSelection())) return;
      audio.currentTime = Number(w.dataset.t) / 1000;
      root.history.replaceState(null, '', '#' + ep.id + '-' + Math.floor(w.dataset.t / 1000));
      audio.play();
    });
  });

  function go() {
    var p = place(root.location.hash), ep = p && doc.getElementById(p.ep);
    if (!ep) return;
    var script = ep.querySelector('details'), audio = ep.querySelector('audio');
    if (script) script.open = true;
    if (audio && p.at) audio.currentTime = p.at;
    ep.scrollIntoView();
  }
  root.addEventListener('hashchange', go);
  go();
})(window);
