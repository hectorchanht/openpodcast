// Episode page: the transcript follows the voice, a word plays from its own moment, and the address
// bar carries the place (#ep7, or #ep7-35 for 35 seconds in). One recording plays at a time, in the
// reader's language: an episode has one .take per recorded edition and CSS shows the reader's.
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
  /** The address of one moment. The two editions have their own times, so the link names the language when both exist. */
  function moment(href, lang, ep, ms) {
    var u = new URL(href);
    if (lang) u.searchParams.set('lang', lang === 'en' ? 'en' : 'zh');
    u.hash = ep + '-' + Math.floor(ms / 1000);
    return u.href;
  }
  root.OpenPodcastPlayer = { place: place, wordAt: wordAt, moment: moment };

  var doc = root.document;
  if (!doc || !doc.querySelectorAll) return;
  var players = [].slice.call(doc.querySelectorAll('.ep audio'));

  players.forEach(function (audio) {
    var ep = audio.closest('.ep'), take = audio.closest('.take');
    var words = [].slice.call(take.querySelectorAll('b[data-t]'));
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
    audio.addEventListener('error', function () { take.querySelector('.fail').hidden = false; });
    take.addEventListener('click', function (ev) {
      var w = ev.target.closest('b[data-t]');
      if (!w || String(root.getSelection && root.getSelection())) return;
      audio.currentTime = Number(w.dataset.t) / 1000;
      root.history.replaceState(null, '', moment(root.location.href, take.lang, ep.id, w.dataset.t));
      audio.play();
    });
  });

  function shown(el) { return el.getClientRects().length > 0; }
  // A language switch hides the other edition; a voice must not go on from a player nobody can see.
  // Nor does a time in the address bar: it belongs to the edition that was left.
  var lang = doc.documentElement.lang;
  new root.MutationObserver(function () {
    if (doc.documentElement.lang === lang) return;
    lang = doc.documentElement.lang;
    players.forEach(function (p) { if (!shown(p)) p.pause(); });
    var p = place(root.location.hash), ep = p && p.at && doc.getElementById(p.ep);
    if (ep && ep.querySelector('.take[lang]')) root.history.replaceState(null, '', '#' + p.ep);
  }).observe(doc.documentElement, { attributes: true, attributeFilter: ['lang'] });

  function go() {
    var p = place(root.location.hash), ep = p && doc.getElementById(p.ep);
    if (!ep) return;
    var take = [].slice.call(ep.querySelectorAll('.take')).filter(shown)[0] || ep;
    var script = take.querySelector('details'), audio = take.querySelector('audio');
    if (script) script.open = true;
    if (audio && p.at) audio.currentTime = p.at;
    ep.scrollIntoView();
  }
  root.addEventListener('hashchange', go);
  go();
})(window);
