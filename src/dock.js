/*
 * Where the docked panel lives in YouTube's own page. A slot is a container in the page's normal flow:
 * the panel goes in as one more element, the page makes room for it and nothing ends up covered.
 */
(function (root) {
  'use strict';
  const YTEQ = (root.YTEQ = root.YTEQ || {});

  /**
   * Narrowest side column (px) where the panel shows its 10 bands without scrolling. With a 16:9 video
   * YouTube's column measures 372 px in a 1280 px window, 376 in 1366 and 528 in 1920.
   */
  const SIDE_MIN = 340;

  /** Is there a page to dock to on this site? YouTube Music has no such column: there it floats. */
  const supported = (hostname) => hostname === 'www.youtube.com';

  /**
   * The slot for the panel right now: the top of the column beside the video or, if that column is
   * missing, too narrow or taken by an open live chat, right under the video. null where there is no
   * video page (home, Shorts…) and in full screen.
   */
  function findSlot(doc) {
    if (doc.fullscreenElement) return null;
    const page = doc.querySelector('ytd-watch-flexy');
    if (!page) return null;
    // Hidden containers (YouTube keeps the watch page in the DOM when you leave it) measure 0.
    const side = page.querySelector('#secondary-inner');
    const below = page.querySelector('#below');
    const sideFits = !!side && side.clientWidth >= SIDE_MIN;
    const belowFits = !!below && below.clientWidth > 0;
    if (sideFits && !(belowFits && chatOpen(side))) return { el: side, name: 'side' };
    return belowFits ? { el: below, name: 'below' } : null;
  }

  /**
   * Is a live chat open in this column? Its new messages and its text box are at the bottom: a panel on
   * top would push them off the screen. (In theater mode a wide window moves the chat out of the column.)
   */
  function chatOpen(side) {
    const chat = side.querySelector('ytd-live-chat-frame');
    return !!chat && chat.clientHeight > 0 && !chat.hasAttribute('collapsed');
  }

  /**
   * Moves el into parent, as its first child when `first`: YouTube puts the playlist back on top when its
   * layout changes (window size, theater mode), so being in there already is not enough. moveBefore (Chrome 133+) keeps the focus and
   * the loaded styles; older versions reload them, which shows as a short flash.
   */
  function move(parent, el, first) {
    if (el.parentNode === parent && (!first || parent.firstChild === el)) return;
    const ref = first ? parent.firstChild : null;
    if (parent.moveBefore && el.isConnected && parent.isConnected) {
      try {
        parent.moveBefore(el, ref);
        return;
      } catch {
        // Not movable in place (e.g. another document): insert it the usual way.
      }
    }
    parent.insertBefore(el, ref);
  }

  YTEQ.dock = { SIDE_MIN, supported, findSlot, move };
})(globalThis);
