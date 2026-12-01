# dsh-composer-plugins

给 **DeepSeek Harness（DSH）** 用的两个输入框（composer）插件。它们互不依赖，可以只装其中一个。

| 目录 | 插件 id | 一句话 |
|---|---|---|
| 根目录（`./`） | `@local/dsh-dock-stats` | 输入框上方的统计条：余额 / 今日费用 / 本次费用 / 上下文压力，右侧三颗可自定义的快捷按钮 |
| [`enter-newline/`](./enter-newline) | `@local/enter-newline` | 输入框里按回车是换行，不是发送 |

## 仓库结构

```
dsh-composer-plugins/
├── package.json           ← dock-stats 插件包（仓库根就是一个完整插件包）
├── index.js  client.js    宿主侧注册两条只读接口 / 界面侧注入两个插槽
├── locale/  icon.svg  cordis.patch.yml
├── enter-newline/         ← 第二个独立插件包，结构与上面同构
├── LICENSE
└── README.md
```

> 仓库根目录**就是** `dsh-dock-stats` 插件包本体（`package.json` 在根上，不是子目录），这样 profile 里已有的 `link:…/dsh-dock-stats` 不用改动；`enter-newline/` 是平级的第二个插件包，单独 `link` 即可。

---

# 插件一：输入框统计条（dsh-dock-stats）

把「余额 / 今日费用 / 本次费用 / 上下文压力」直接压在输入框上方，省得来回翻设置页。

只读本地会话日志，不发任何网络请求（余额除外，走 DSH 账户服务）。

## 显示什么

| 读数 | 数据来源 | 刷新 |
|---|---|---|
| 余额 ¥6.919 | DSH 账户服务 | 每分钟 |
| 今日费用 ≈ ¥0.48 | 扫描 `sessions/` 下当天的全部会话日志，按每条 assistant 消息自带的时间戳计价 | 每分钟（内存缓存） |
| 本次费用 ≈ ¥0.007 | 草稿字数 ÷ 1.5 估 token，加上历史 token（按缓存命中价）+ 假定 800 输出 token | 输入时即时 |
| 上下文 18% 186k / 1.05M ≈ ¥20.70 | 引擎的 `contextPressure` | 每 5 秒 |

上下文条在超过 85% 时会变红并提示「打 /compact」；撞到最大输出 token 上限时会显示「上次输出被截断」；刚压缩完读数还没刷新时显示「已压缩 · 下条消息刷新」，避免把压缩前的旧数字当真。

## 三颗按钮

按钮的菜单内容全部在 `client.js` 顶部三个数组里，改数组即可，不需要动渲染代码：

| 按钮 | 常量 | 作用 |
|---|---|---|
| 模板 | `PROMPTS` | 常用提示词，点一下插进输入框 |
| 上下文压缩 | `COMPRESSIONS` | 插入 `/compact`、`/digest` |
| 硬笔楷书间架结构分析 | `CALLIGRAPHY` | 作者自用的书法提示词（示例，可整组删掉） |

数组项可以是字符串，也可以是对象：

```js
{
  text: '插入的正文',
  label: '菜单里显示的标题',            // 可省，省了显示 text
  hint: '鼠标悬停的第二行说明',          // 可省
  color: '#92400e',                    // 菜单文字色
  tint: 'rgba(146, 64, 14, 0.07)',      // 常态底色
  hoverTint: 'rgba(146, 64, 14, 0.16)', // 悬停底色
  dividerBefore: true,                 // 在这一项前面加一条分隔线
}
```

按钮颜色在 `ACCENT` 里统一定义：模板深青 `#0f766e`、上下文压缩深靛 `#312e81`、书法深赭 `#92400e`。

## 计价规则

按官方公布表：**高峰**为北京时间工作日 9:00–12:00、14:00–18:00（法定节假日与调休日除外），单价（元 / 百万 token）：

| | 命中缓存 | 未命中 | 输出 |
|---|---|---|---|
| 高峰 | 0.04 | 2 | 8 |
| 空闲 | 0.02 | 1 | 4 |

每条 assistant 消息按**它自己那次请求的时间**计价，所以跨时段的会话不会被一刀切成同一个价。

节假日表 `HOLIDAYS` / `MAKEUP_WORKDAYS` 在 `index.js` 里，已覆盖 2026–2027，**每年国务院公布放假安排后需要手工更新**，否则节假日会按高峰价偏高。

## 安装

两个插件都走 DSH 的 bundle 机制。以截图里的 profile（`~/.dsh/profiles/desktop`）为例：

```json
{
  "dependencies": {
    "@local/dsh-dock-stats": "link:<仓库绝对路径>",
    "@local/enter-newline": "link:<仓库绝对路径>/enter-newline"
  },
  "dsh": {
    "profile": {
      "bundles": ["@local/dsh-dock-stats", "@local/enter-newline"]
    }
  }
}
```

然后在 profile 目录执行 `pnpm install`，重启 DSH。

插件由各自的 `cordis.patch.yml` 注册。本仓库里：

- `index.js` 宿主侧，注册两条只读接口 `/dsh-dock-stats/pressure`、`/dsh-dock-stats/today`；
- `client.js` 界面侧，注入 `conversation.input.dock` 与 `conversation.composer.dock` 两个插槽。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `sessionsRoot` | `~/.dsh/sessions` | 会话日志根目录，「今日费用」扫这里。DSH 数据目录被搬过（例如放到别的盘）时需要显式指定 |

```yaml
- id: dsh-dock-stats
  name: '@local/dsh-dock-stats'
  config:
    sessionsRoot: "D:/dsh-data/sessions"
```

## 已知限制

- **上下文读数天然滞后一次请求**：它读的是上一次完成的请求的用量。压缩本身也是一次请求，所以刚压缩完必须等下一条消息才刷新——插件用「已压缩」占位来避免误导。
- **「今日费用」只统计本机日志**：换机器或清了日志，数字就会归零；它不调用账单接口。
- 单价表与节假日表写死在源码里，官方调价后需要改 `RATES`。
- 「本次费用」是估算：历史 token 按缓存命中价算，输出按固定 800 token 估，实际会有偏差。
- 只在 Windows 的 DSH 桌面版验证过。

## 隐私

- 只读取本机会话日志与会话内存，不上传任何内容；
- 唯一的网络调用是读取账户余额，走 DSH 已登录的账户服务；
- 会话日志里含有对话正文，插件只提取 `usage` 数字，不读取也不记录文本。

---

# 插件二：回车换行（enter-newline）

输入框里按 **Enter 是换行**，不再直接发送；发送改用 **Ctrl+Enter**。

这个改动只影响聊天输入框，不影响其他任何输入区域。

## 行为细节

| 情形 | 结果 |
|---|---|
| 输入框里按 `Enter` | 插入换行 |
| `Ctrl+Enter` / `Cmd+Enter` | 正常发送（原快捷键保留） |
| `Shift+Enter` | 换行（本来就是换行，原样放行） |
| 中文输入法还在拼字时按 `Enter` | 交给输入法上屏，不拦截 |
| `/` 命令菜单或 `@` 提及菜单打开时按 `Enter` | 接受当前候选，不拦截 |
| 输入框以外的 `Enter` | 完全不处理 |

## 实现方式

监听 `keydown` 捕获阶段，把输入框内不带修饰键的 `Enter` 转成一次合成的 **Shift+Enter** 事件——编辑器本来就会把 Shift+Enter 解析成换行，所以不需要调用编辑器内部 API，草稿的光标位置和撤销历史都不受影响。

```
[data-composer-input]  只处理这个输入框内的按键
[data-trigger-menu]    菜单打开时放行（Enter = 选择候选）
```

宿主侧 `index.js` 是空实现，行为全在 `client.js`。

## 安装

见上面「安装」一节，把 `@local/enter-newline` 加进 dependencies 与 bundles 即可。

## 已知限制

- 依赖 DSH 输入框的 `data-composer-input` 属性与「Shift+Enter = 换行」这一内建行为；未来版本若改动这两处，插件会退化为「回车照常发送」，不会破坏输入。
- 与「Enter 发送」类插件互斥。

---

# 相关仓库

- [dsh-mech-compact](https://github.com/gaojibodev/dsh-mech-compact) — `/digest` 机械压缩插件，统计条「上下文压缩」按钮里的命令来自它
- [dsh-app-import](https://github.com/gaojibodev/dsh-app-import) — 把 DeepSeek App 导出的会话导入 DSH 会话

---

# License

MIT
