'use strict';
// Which part of YouTube's page the docked panel goes in (src/dock.js), with a stand-in for the DOM.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers');

const { dock } = load(['dock.js']);

/**
 * A document with a watch page whose side column and below-the-video container measure these widths.
 * chat = the live chat of the side column: { height, collapsed }.
 */
function page({ side, below, chat = null, fullscreen = null, watch = true }) {
  const els = { '#secondary-inner': side, '#below': below };
  const chatEl = chat && { clientHeight: chat.height, hasAttribute: (name) => name === 'collapsed' && !!chat.collapsed };
  const inside = (id) => (sel) => (id === '#secondary-inner' && sel === 'ytd-live-chat-frame' ? chatEl : null);
  const flexy = {
    querySelector: (sel) => (els[sel] == null ? null : { id: sel, clientWidth: els[sel], querySelector: inside(sel) }),
  };
  return { fullscreenElement: fullscreen, querySelector: (sel) => (watch && sel === 'ytd-watch-flexy' ? flexy : null) };
}
const where = (doc) => (dock.findSlot(doc) || {}).name || null;

test('dock: beside the video when the column is wide enough, else under the video', () => {
  assert.equal(where(page({ side: 376, below: 942 })), 'side', '16:9 video in a 1366 px window');
  assert.equal(where(page({ side: dock.SIDE_MIN, below: 700 })), 'side');
  assert.equal(where(page({ side: dock.SIDE_MIN - 1, below: 700 })), 'below');
  assert.equal(where(page({ side: 0, below: 468 })), 'below', 'one-column layout: the column measures 0');
  assert.equal(where(page({ below: 468 })), 'below', 'no side column at all');
});

test('dock: an open live chat keeps the side column to itself', () => {
  assert.equal(where(page({ side: 376, below: 942, chat: { height: 596 } })), 'below');
  assert.equal(where(page({ side: 376, below: 942, chat: { height: 0, collapsed: true } })), 'side', 'closed');
  assert.equal(where(page({ side: 376, below: 942, chat: { height: 48, collapsed: true } })), 'side', 'folded to a button');
  assert.equal(where(page({ side: 376, below: 942, chat: { height: 0 } })), 'side', 'in the page, but not shown');
  assert.equal(where(page({ side: 376, chat: { height: 596 } })), 'side', 'nowhere else to go');
});

test('dock: no slot outside a visible video page or in full screen', () => {
  assert.equal(where(page({ watch: false })), null, 'home before any video');
  assert.equal(where(page({ side: 0, below: 0 })), null, 'the watch page is kept hidden after leaving it');
  assert.equal(where(page({})), null, 'YouTube renamed its containers');
  assert.equal(where(page({ side: 376, below: 942, fullscreen: {} })), null);
});

test('dock: only on www.youtube.com', () => {
  assert.equal(dock.supported('www.youtube.com'), true);
  assert.equal(dock.supported('music.youtube.com'), false);
});

test('dock: move() inserts once, and falls back where moveBefore is missing or refuses', () => {
  const parent = (extra) => ({
    isConnected: true,
    firstChild: 'first',
    calls: [],
    insertBefore(el, ref) {
      this.calls.push(['insertBefore', ref]);
      el.parentNode = this;
      if (ref) this.firstChild = el;
    },
    ...extra,
  });
  const old = parent();
  const el = { isConnected: true, parentNode: null };
  dock.move(old, el, true);
  dock.move(old, el, true); // already there: nothing to do
  assert.deepEqual(old.calls, [['insertBefore', 'first']]);
  old.firstChild = 'playlist'; // YouTube put its playlist on top
  dock.move(old, el, true);
  assert.deepEqual(old.calls.slice(1), [['insertBefore', 'playlist']], 'back to the top');
  old.firstChild = 'other';
  dock.move(old, el, false); // floating: any place in the parent will do
  assert.equal(old.calls.length, 2);

  const modern = parent({
    moveBefore(node, ref) {
      this.calls.push(['moveBefore', ref]);
      node.parentNode = this;
    },
  });
  dock.move(modern, el, false);
  assert.deepEqual(modern.calls, [['moveBefore', null]]);

  const refuses = parent({
    moveBefore() {
      throw new Error('HierarchyRequestError');
    },
  });
  dock.move(refuses, el, true);
  assert.deepEqual(refuses.calls, [['insertBefore', 'first']]);
});
