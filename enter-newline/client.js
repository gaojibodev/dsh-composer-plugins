window.__ModuleLoader__.load({
  id: '@local/enter-newline',
  factory(require) {
    // The composer host element carries this attribute; only keys pressed
    // inside it are rewritten.
    const COMPOSER_INPUT = '[data-composer-input]';
    // The slash-command and reference pickers render this marker. While one is
    // open, Enter means "accept the highlighted suggestion", so it must pass
    // through untouched.
    const TRIGGER_MENU = '[data-trigger-menu]';

    function isComposing(event) {
      return event.isComposing === true || event.keyCode === 229;
    }

    function composerRoot(target) {
      return target instanceof Element ? target.closest(COMPOSER_INPUT) : null;
    }

    function menuIsOpen() {
      return document.querySelector(TRIGGER_MENU) !== null;
    }

    /**
     * Replay the key as Shift+Enter, which the composer resolves to a line
     * break. The editor already handles that chord, so no internal API is
     * needed and the draft keeps its caret and undo history.
     */
    function insertLineBreak(root) {
      const replay = new KeyboardEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
        composed: true,
      });
      try {
        Object.defineProperty(replay, 'keyCode', { get: () => 13 });
        Object.defineProperty(replay, 'which', { get: () => 13 });
      } catch {
        // Older engines refuse to redefine these; key/code are enough.
      }
      root.dispatchEvent(replay);
    }

    function onKeyDown(event) {
      if (event.key !== 'Enter') return;
      // Modifier chords keep their own meaning: Shift+Enter is already a line
      // break, Ctrl/Cmd+Enter is complementary delivery, Alt is left alone.
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isComposing(event)) return;
      const root = composerRoot(event.target);
      if (root === null) return;
      if (menuIsOpen()) return;
      event.preventDefault();
      event.stopPropagation();
      insertLineBreak(root);
    }

    return {
      inject: [],
      apply(ctx) {
        ctx.effect(() => {
          document.addEventListener('keydown', onKeyDown, true);
          return () => document.removeEventListener('keydown', onKeyDown, true);
        });
      },
    };
  },
});
