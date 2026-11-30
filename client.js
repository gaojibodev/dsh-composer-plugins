window.__ModuleLoader__.load({
  id: '@local/dsh-dock-stats',
  factory(require) {
    const React = require('react');
    const h = React.createElement;

    /** One line of muted text matching the shipped dock readouts. */
    const LINE = {
      fontSize: '13px',
      lineHeight: '18px',
      color: 'var(--dsw-alias-label-secondary)',
      whiteSpace: 'nowrap',
      fontVariantNumeric: 'tabular-nums',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
    };

    const COLORS = {
      ok: 'var(--dsw-alias-state-success-primary)',
      warn: 'var(--dsw-alias-state-warn-primary)',
      bad: 'var(--dsw-alias-state-error-primary)',
    };

    /** Wallet amounts arrive as raw decimal strings; trim them to 3 decimals. */
    function amount(value) {
      const n = Number(value);
      return Number.isFinite(n) ? n.toFixed(3) : String(value);
    }

    /** Append a dim separator so adjacent readouts stay distinguishable. */
    function withSeparator(node) {
      return h(React.Fragment, null, node,
        h('span', { style: { opacity: 0.35, margin: '0 1px' } }, '·'));
    }

    function money(wallets, bonusWallets) {
      const main = (wallets ?? [])
        .map((w) => `${w.currency === 'CNY' ? '¥' : '$'}${amount(w.balance)}`)
        .join(' ');
      const bonus = (bonusWallets ?? []).reduce((n, w) => n + Number(w.balance ?? 0), 0);
      const bonusText = bonus > 0 ? `（赠 ¥${bonus.toFixed(3)}）` : '';
      return `${main || '¥0.000'}${bonusText}`;
    }

    function compact(n) {
      if (!Number.isFinite(n)) return '—';
      return n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1000)}k`;
    }

    function BalanceReadout({ ctx }) {
      const [text, setText] = React.useState('余额 …');

      React.useEffect(() => {
        let alive = true;
        const client = {
          version: '1.0.0',
          locale: typeof navigator !== 'undefined' ? navigator.language : 'zh-CN',
          timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
        };
        const load = async () => {
          try {
            const account = ctx.remote?.account;
            if (!account || typeof account.getBalance !== 'function') {
              if (alive) setText('余额 不可用');
              return;
            }
            const result = await account.getBalance(client);
            if (!alive) return;
            if (!result || result.ok !== true) { setText('余额 读取失败'); return; }
            const balance = result.value;
            if (balance === null || balance === undefined) { setText('余额 未登录'); return; }
            if (balance.status !== 'ready') { setText('余额 读取失败'); return; }
            setText(`余额 ${money(balance.value, balance.bonusWallets)}`);
          } catch {
            if (alive) setText('余额 —');
          }
        };
        load();
        const timer = setInterval(load, 60000);
        return () => { alive = false; clearInterval(timer); };
      }, []);

      return withSeparator(h('span', { style: LINE, title: 'DeepSeek 账户余额（每分钟刷新）' }, text));
    }

    /** Rough token count for mixed Chinese/English text (~1.5 chars per token). */
    const CHARS_PER_TOKEN = 1.5;
    /** Assumed reply size when pricing a send, in tokens. */
    const ASSUMED_OUTPUT_TOKENS = 800;

    const RATE_PEAK = { cachedInput: 0.04, input: 2, output: 8 };
    const RATE_OFFPEAK = { cachedInput: 0.02, input: 1, output: 4 };
    const PER_MILLION = 1_000_000;

    function draftText() {
      if (typeof document === 'undefined') return '';
      const input = document.querySelector('[data-composer-input]');
      return input?.innerText ?? input?.textContent ?? '';
    }

    function DraftCostReadout({ sessionId }) {
      const [used, setUsed] = React.useState(null);
      const [peakNow, setPeakNow] = React.useState(false);
      const [chars, setChars] = React.useState(() => draftText().length);

      React.useEffect(() => {
        let alive = true;
        const load = async () => {
          if (!sessionId) return;
          try {
            const response = await fetch(
              `/dsh-dock-stats/pressure?sessionId=${encodeURIComponent(sessionId)}`,
              { credentials: 'same-origin' },
            );
            const data = await response.json();
            if (!alive || !data?.ok) return;
            if (typeof data.used === 'number') setUsed(data.used);
            setPeakNow(data.usage?.peakNow === true);
          } catch { /* keep the previous reading */ }
        };
        load();
        const timer = setInterval(load, 5000);

        // The composer is a contenteditable surface: watch its input events so
        // the estimate follows typing without waiting for the poll.
        const onInput = () => setChars(draftText().length);
        document.addEventListener('input', onInput, true);
        return () => {
          alive = false;
          clearInterval(timer);
          document.removeEventListener('input', onInput, true);
        };
      }, [sessionId]);

      const rate = peakNow ? RATE_PEAK : RATE_OFFPEAK;
      const newTokens = Math.ceil(chars / CHARS_PER_TOKEN);
      const history = used === null ? 0 : Math.max(0, used - newTokens);
      const cost = (history / PER_MILLION) * rate.cachedInput
        + (newTokens / PER_MILLION) * rate.input
        + (ASSUMED_OUTPUT_TOKENS / PER_MILLION) * rate.output;

      const title = [
        `草稿 ${chars} 字 ≈ ${newTokens} tokens`,
        `历史 ${history.toLocaleString()} tokens（按缓存命中价）`,
        `输出按 ${ASSUMED_OUTPUT_TOKENS} tokens 估`,
        `当前${peakNow ? '高峰' : '空闲'}时段：命中 ${rate.cachedInput} / 未命中 ${rate.input} / 输出 ${rate.output}（元每百万 token）`,
      ].join('\n');

      return h('span', { style: LINE, title }, `本次费用 ≈ ¥${cost.toFixed(3)}`);
    }

    function TodayReadout() {
      const [state, setState] = React.useState(null);

      React.useEffect(() => {
        let alive = true;
        const load = async () => {
          try {
            const response = await fetch('/dsh-dock-stats/today', { credentials: 'same-origin' });
            const data = await response.json();
            if (alive && data?.ok) setState(data);
          } catch { /* keep the previous reading */ }
        };
        load();
        const timer = setInterval(load, 60000);
        return () => { alive = false; clearInterval(timer); };
      }, []);

      if (!state) return h('span', { style: LINE, title: '今日费用（跨会话汇总）' }, '今日费用 —');

      const title = [
        `今日费用 · ${state.rounds ?? 0} 轮`,
        `输入 ${(state.inputTokens ?? 0).toLocaleString()} tokens`,
        `输出 ${(state.outputTokens ?? 0).toLocaleString()} tokens`,
        '按各轮发生时段计价（高峰 0.04/2/8，空闲半价）',
        '数据每分钟刷新',
      ].join('\n');

      return withSeparator(h('span', { style: LINE, title }, `今日费用 ≈ ¥${(state.cost ?? 0).toFixed(2)}`));
    }

    /** Click-to-insert prompt templates. Edit this list to taste. */
    const PROMPTS = [
      '先搜再答，并给出来源链接。',
      '涉及 SAP 请用 ABAP 术语回答，事务码、表名写全。',
      '崩铁角色养成：按光锥 → 遗器套装与主副词条 → 属性阈值（速度/暴击）→ 配队 → 技能加点的顺序回答，并注明适用版本。',
      '总结成要点，不超过 5 条。',
      '列成对比表格。',
      '翻译成英文。',
      '继续。',
    ];

    /**
     * Calligraphy analysis prompts, grouped under their own button: they point
     * at a file in the workspace and would otherwise sit oddly among the
     * everyday one-liners.
     */
    const CALLIGRAPHY = [
      {
        text: '硬笔楷书·加字：按 硬笔楷书书法学习\\模板-加字提示词.md 的四步法分析并加进例字文档：字',
        label: '加字（四步法 + 写入例字文档）',
        hint: '插入后把最后的「字」换成要分析的汉字',
        color: '#92400e',
        tint: 'rgba(146, 64, 14, 0.07)',
        hoverTint: 'rgba(146, 64, 14, 0.16)',
      },
    ];

    /**
     * Compaction commands get their own button: they are not reusable prose and
     * mixing them into the template list buried the everyday prompts.
     */
    const COMPRESSIONS = [
      {
        text: '/compact',
        label: '模型压缩（调用模型，生成模型摘要，需要精细上下文时使用）',
        hint: '摘要更贴近原文；历史会被 shadow 掉，上下文通常降到 2~5%',
      },
      {
        text: '/digest',
        label: '机械压缩（不调用模型，生成机械摘要，主要用于归档）',
        hint: '规则生成摘要，不调用模型；摘要格式与 /compact 相同',
      },
    ];

    /** Pill colours: one colour per group, so a glance identifies the button. */
    const ACCENT = {
      templates: '#0f766e',
      compression: '#312e81',
      calligraphy: '#92400e',
    };

    let menuElement = null;

    function closePromptMenu() {
      if (menuElement && menuElement.parentNode) menuElement.parentNode.removeChild(menuElement);
      menuElement = null;
    }

    /**
     * Build the list imperatively: no portal, no extra React root.
     * `entries` is the list to show; `accent` colours the command rows.
     */
    function openPromptMenu(anchor, inputActions, entries, accent) {
      closePromptMenu();
      const rect = anchor.getBoundingClientRect();
      const menu = document.createElement('div');
      Object.assign(menu.style, {
        position: 'fixed',
        left: '8px',
        bottom: `${window.innerHeight - rect.top + 6}px`,
        zIndex: '2147483000',
        minWidth: '240px',
        maxWidth: 'min(440px, calc(100vw - 24px))',
        padding: '4px',
        borderRadius: '10px',
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-overlay)',
        boxShadow: '0 8px 24px rgba(0, 0, 0, 0.18)',
        display: 'flex',
        flexDirection: 'column',
        gap: '2px',
      });

      entries.forEach((entry, index) => {
        const spec = typeof entry === 'string' ? { text: entry } : entry;
        const text = spec.text;
        const addRule = () => {
          const line = document.createElement('div');
          Object.assign(line.style, { height: '1px', background: 'var(--dsw-alias-border-l1)', margin: '2px 6px 4px' });
          menu.appendChild(line);
        };
        if (spec.dividerBefore) addRule();

        // A leading slash means a command: inserting it and pressing Enter runs
        // the host command instead of sending a chat message.
        const isCommand = text.startsWith('/');
        const item = document.createElement('button');
        item.type = 'button';
        item.textContent = '';
        item.appendChild(document.createTextNode(spec.label ?? text));
        if (isCommand) {
          // Keep the command itself visible, right-aligned and dim.
          const chip = document.createElement('span');
          chip.textContent = text;
          Object.assign(chip.style, {
            marginLeft: 'auto',
            flexShrink: '0',
            alignSelf: 'flex-start',
            opacity: 0.55,
            fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
          });
          item.appendChild(chip);
        }
        item.title = isCommand
          ? `插入 ${text}，回车执行${spec.hint ? `\n${spec.hint}` : ''}`
          : (spec.hint ? `${spec.hint}\n${text}` : `插入：${text}`);
        Object.assign(item.style, {
          font: 'inherit',
          fontSize: '12px',
          lineHeight: '17px',
          textAlign: 'left',
          padding: '6px 10px',
          borderRadius: '6px',
          border: 'none',
          display: 'flex',
          alignItems: isCommand ? 'flex-start' : 'center',
          gap: '8px',
          background: spec.tint || 'transparent',
          color: spec.color || (isCommand ? accent : 'var(--dsw-alias-label-primary)'),
          fontWeight: spec.color ? '600' : (isCommand ? '600' : '400'),
          cursor: 'pointer',
          whiteSpace: isCommand ? 'normal' : 'nowrap',
        });
        item.addEventListener('mouseenter', () => {
          item.style.background = spec.hoverTint || 'var(--dsw-alias-bg-layer-2)';
        });
        item.addEventListener('mouseleave', () => {
          item.style.background = spec.tint || 'transparent';
        });
        item.addEventListener('click', (event) => {
          event.stopPropagation();
          closePromptMenu();
          inputActions.setDraft(text);
        });
        menu.appendChild(item);
        const nextEntry = entries[index + 1];
        const nextText = typeof nextEntry === 'string' ? nextEntry : nextEntry && nextEntry.text;
        if (!spec.dividerBefore && isCommand && !(nextText && nextText.startsWith('/'))) addRule();
      });

      document.body.appendChild(menu);
      menuElement = menu;

      // Width is content-driven (the compaction labels are long), so the left
      // edge can only be clamped once the menu is in the document.
      const width = menu.offsetWidth || 240;
      menu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))}px`;

      // Close on any click outside the menu, on Escape, or on scroll.
      setTimeout(() => {
        document.addEventListener('click', (event) => {
          if (menuElement && !menuElement.contains(event.target)) closePromptMenu();
        }, { capture: true, once: true });
        document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePromptMenu(); }, { once: true });
      }, 0);
    }

    /**
     * One pill that drops an insertable list above itself. Templates and
     * compaction share it so the two buttons cannot drift apart.
     */
    function MenuButton({ label, title, color, entries, inputActions }) {
      const ref = React.useRef(null);
      React.useEffect(() => () => closePromptMenu(), []);
      if (!inputActions || typeof inputActions.setDraft !== 'function') return null;

      // Rendered as a plain inline control; the host row decides alignment.
      return h('button', {
        ref,
        type: 'button',
        title,
        onClick: (event) => {
          event.stopPropagation();
          if (menuElement) { closePromptMenu(); return; }
          if (ref.current) openPromptMenu(ref.current, inputActions, entries, color);
        },
        onMouseEnter: (event) => { event.currentTarget.style.opacity = '0.85'; },
        onMouseLeave: (event) => { event.currentTarget.style.opacity = '1'; },
        style: {
          font: 'inherit',
          fontSize: '13px',
          lineHeight: '18px',
          fontWeight: 600,
          padding: '2px 10px',
          borderRadius: '999px',
          border: 'none',
          background: color,
          color: '#ffffff',
          cursor: 'pointer',
          whiteSpace: 'nowrap',
        },
      }, label);
    }

    /**
     * Streaming is detected from the composer's stop control, not from content
     * growth: this row itself lives inside the scroll container, so showing it
     * changes scrollHeight and would look like growth.
     */
    function isReplyRunning() {
      return !!document.querySelector('[aria-label*="停止"], [aria-label*="Stop"], [title*="停止"]');
    }

    /** The transcript scroller is the tallest element that actually scrolls. */
    function findTranscriptScroller() {
      let best = null;
      for (const element of document.querySelectorAll('div, main, section, article')) {
        if (element.scrollHeight <= element.clientHeight + 8) continue;
        const style = getComputedStyle(element);
        if (!/(auto|scroll)/.test(style.overflowY)) continue;
        if (element.clientHeight < 200) continue;
        if (!best || element.clientHeight > best.clientHeight) best = element;
      }
      return best;
    }

    /**
     * Row above the composer: visible only while the transcript is scrolled to
     * the bottom. Once the user scrolls up, messages flow into this band, so the
     * row collapses instead of overlapping them.
     */
    function ComposerRow(props) {
      const [atBottom, setAtBottom] = React.useState(true);

      React.useEffect(() => {
        let target = null;
        let timer = null;
        let shown = true;
        let lastTop = -1;
        let lastHeight = -1;
        let lastGrowth = 0;
        let suppressUntil = 0;

        const setShown = (next) => {
          if (next === shown) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            timer = null;
            shown = next;
            // Our own layout change makes the browser adjust scrollTop; mark a
            // quiet window so that adjustment is not read as a user scroll.
            suppressUntil = Date.now() + 500;
            setAtBottom(next);
          }, 120);
        };

        const update = (fromScroll) => {
          if (!target || !target.isConnected) {
            target = findTranscriptScroller();
            lastTop = -1;
            lastHeight = -1;
          }
          if (!target) return;

          const top = target.scrollTop;
          const height = target.scrollHeight;
          const distance = height - top - target.clientHeight;
          const userMovedUp = lastTop >= 0 && top < lastTop - 24 && Date.now() > suppressUntil;

          // Streaming is read from the composer's stop control: this row lives
          // inside the scroll container, so its own height changes would look
          // like content growth and start a hide/show loop.
          const streaming = isReplyRunning();
          if (streaming) lastGrowth = Date.now();

          lastTop = top;
          lastHeight = height;

          if (streaming) { setShown(false); return; }
          // Hiding needs a deliberate upward scroll; showing may also come from
          // the poll once the reply finished and the view sits at the bottom.
          if (userMovedUp && distance > 32) setShown(false);
          else if (!fromScroll && !userMovedUp && distance <= 6) setShown(true);
          else if (distance <= 6) setShown(true);
        };

        const onScroll = (event) => {
          if (target && event.target !== target && !target.contains(event.target)) return;
          update(true);
        };

        findTranscriptScroller();
        update(false);
        document.addEventListener('scroll', onScroll, { capture: true, passive: true });
        const poll = setInterval(() => update(false), 250);
        return () => {
          document.removeEventListener('scroll', onScroll, { capture: true });
          clearInterval(poll);
          if (timer) clearTimeout(timer);
        };
      }, []);

      if (!atBottom) return null;

      return h('div', {
        style: {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-start',
          gap: '10px',
          width: '100%',
          maxWidth: 'var(--dsh-composer-card-max-width)',
          margin: '0 auto',
          padding: '2px 20px',
          boxSizing: 'border-box',
          flexWrap: 'wrap',
        },
      },
      h(BalanceReadout, { ctx: props.ctx }),
      h(TodayReadout, {}),
      h(DraftCostReadout, { sessionId: props.sessionId }),
      h('span', { style: { marginLeft: '18px', display: 'inline-flex', alignItems: 'center', gap: '8px' } },
        h(MenuButton, {
          label: '模板',
          title: '插入提示词模板',
          color: ACCENT.templates,
          entries: PROMPTS,
          inputActions: props.inputActions,
        }),
        h(MenuButton, {
          label: '上下文压缩',
          title: '上下文压缩：模型压缩（/compact）· 机械压缩（/digest）',
          color: ACCENT.compression,
          entries: COMPRESSIONS,
          inputActions: props.inputActions,
        }),
        h(MenuButton, {
          label: '硬笔楷书间架结构分析',
          title: '硬笔楷书：加字分析（四步法）',
          color: ACCENT.calligraphy,
          entries: CALLIGRAPHY,
          inputActions: props.inputActions,
        })));
    }

    function PressureReadout({ sessionId }) {
      const [state, setState] = React.useState({ used: null, window: null, cost: null, stale: false });

      React.useEffect(() => {
        let alive = true;
        const load = async () => {
          if (!sessionId) return;
          try {
            const response = await fetch(
              `/dsh-dock-stats/pressure?sessionId=${encodeURIComponent(sessionId)}`,
              { credentials: 'same-origin' },
            );
            const data = await response.json();
            if (!alive) return;
            if (data && data.ok && typeof data.used === 'number' && typeof data.window === 'number') {
              setState({
                used: data.used,
                window: data.window,
                cost: typeof data.usage?.cost === 'number' ? data.usage.cost : null,
                usage: data.usage ?? null,
                truncated: data.lastTurnReason === 'max-tokens',
                stale: data.stale === true,
              });
            } else {
              setState({ used: null, window: null, cost: null, stale: false });
            }
          } catch {
            if (alive) setState({ used: null, window: null, cost: null, stale: false });
          }
        };
        load();
        const timer = setInterval(load, 5000);
        return () => { alive = false; clearInterval(timer); };
      }, [sessionId]);

      if (state.used === null || !state.window) {
        return h('span', { style: LINE, title: '上下文用量（等待会话数据）' }, '上下文 —');
      }

      // The reading always lags one request. A compaction is itself a request,
      // so right after `/compact` the API still returns the pre-compaction size;
      // show a pending state instead of that stale number.
      if (state.stale) {
        return h('span', {
          style: { ...LINE, opacity: 0.6 },
          title: [
            '刚完成上下文压缩，下一条消息发出后才会重新读数。',
            `上一次请求读到的 ${state.used.toLocaleString()} tokens 是压缩前的旧值，已隐藏。`,
          ].join('\n'),
        },
          '上下文',
          h('span', {
            style: {
              width: '90px', height: '6px', borderRadius: '3px',
              background: 'var(--dsw-alias-border-l1)', overflow: 'hidden', display: 'inline-block',
            },
          }),
          h('span', {}, '已压缩 · 下条消息刷新'),
          state.cost === null ? null : h('span', { style: { opacity: 0.85 } }, `· ≈ ¥${state.cost.toFixed(2)}`),
        );
      }

      const percent = Math.max(0, Math.min(100, Math.round((state.used / state.window) * 100)));
      const color = percent >= 85 ? COLORS.bad : percent >= 70 ? COLORS.warn : COLORS.ok;
      const detail = state.usage
        ? `命中 ${(state.usage.cachedInputTokens ?? 0).toLocaleString()} / 未命中 ${(state.usage.inputTokens ?? 0).toLocaleString()} / 输出 ${(state.usage.outputTokens ?? 0).toLocaleString()} tokens，共 ${state.usage.rounds ?? 0} 轮（其中 ${state.usage.peakRounds ?? 0} 轮高峰价）\n高峰：工作日 9-12、14-18；其余时段半价`
        : '';

      return h('span', {
        style: LINE,
        title: `上下文已用 ${percent}%（${state.used.toLocaleString()} / ${state.window.toLocaleString()} tokens）\n${detail}`,
      },
        '上下文',
        h('span', {
          style: {
            width: '90px', height: '6px', borderRadius: '3px',
            background: 'var(--dsw-alias-border-l1)', overflow: 'hidden', display: 'inline-block',
          },
        }, h('span', {
          style: { display: 'block', width: `${percent}%`, height: '100%', background: color, borderRadius: '3px' },
        })),
        h('span', { style: { color, fontWeight: 600 } }, `${percent}%`),
        h('span', { style: { opacity: 0.7 } }, `${compact(state.used)} / ${compact(state.window)}`),
        state.cost === null ? null : h('span', { style: { opacity: 0.85 } }, `· ≈ ¥${state.cost.toFixed(2)}`),
        percent >= 85 ? h('span', {
          style: { color, fontWeight: 600 },
          title: '压缩比拆会话划算：打 /compact 会生成摘要并把旧记录 shadow 掉，上下文能掉到 2~5%。',
        }, '打 /compact') : null,
        state.truncated
          ? h('span', {
            style: { color: COLORS.bad, fontWeight: 600 },
            title: '上一轮输出撞到「最大输出 token 数」上限被截断。临时调高：设置 → 模型 → 编辑 → 自定义设置 → 最大输出 token 数',
          }, '· 上次输出被截断')
          : null,
      );
    }

    return {
      // The account face is a nested remote service: injecting `remote.account`
      // is what wires `ctx.remote.account`.
      inject: ['remote', 'remote.account', 'slots'],
      apply(ctx) {
        // The shipped context ring sits in the composer toolbar, not in a slot,
        // so it can only be hidden with CSS. Its button carries the module class
        // A6Bq1a_trigger plus the localized aria-label.
        ctx.effect(() => {
          const style = document.createElement('style');
          style.dataset.plugin = 'dsh-dock-stats';
          style.textContent = [
            '.A6Bq1a_trigger{display:none !important}',
            'button[aria-label^="上下文已用"]{display:none !important}',
            'button[aria-label*="of context used"]{display:none !important}',
            // Taller composer: the shipped seat sets 336px; keep the editor
            // growing further before it starts to scroll.
            '.an3WzG_composerSeat{--dsh-composer-text-max-height:560px !important}',
            '[class*="composerSeat"]{--dsh-composer-text-max-height:560px !important}',
            // A resting height, so an empty composer is not a single thin line.
            '[data-composer-input]{min-height:104px !important}',
            '[data-composer-input]>*{min-height:inherit}',
          ].join('\n');
          document.head.appendChild(style);
          return () => style.remove();
        }, 'dsh-dock-stats: hide the shipped context ring');

        // One row directly above the composer card: templates on the left, the
        // three money readouts on the right.
        ctx.slots.inject('conversation.input.dock', () =>
          ctx.slots.register(
            { name: 'conversation.input.dock', id: 'dsh-composer-row', order: 11 },
            (props) => h(ComposerRow, { ctx, sessionId: props?.sessionId, inputActions: props?.inputActions }),
          ),
        );
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register(
            { name: 'conversation.composer.dock', id: 'dsh-dock-pressure', order: -2 },
            (props) => h(PressureReadout, { sessionId: props?.sessionId }),
          ),
        );
      },
    };
  },
});
