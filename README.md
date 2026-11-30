# dsh-dock-stats

给 **DeepSeek Harness（DSH）** 用的输入框统计条：把「余额 / 今日费用 / 本次费用 / 上下文压力」直接压在输入框上方，省得来回翻设置页；右侧另有三颗可自定义的快捷按钮。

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
  label: '菜单里显示的标题',      // 可省，省了显示 text
  hint: '鼠标悬停的第二行说明',    // 可省
  color: '#92400e',              // 菜单文字色
  tint: 'rgba(146, 64, 14, 0.07)',   // 常态底色
  hoverTint: 'rgba(146, 64, 14, 0.16)', // 悬停底色
  dividerBefore: true,           // 在这一项前面加一条分隔线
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

节假日表 `HOLIDAYS` / `MAKEUP_WORKDAYS` 在 `index.js` 里，已覆盖 2026–2027，**每年国务院公布放假安排后需要手工更新**，否则费用会在节假日按高峰价偏高。

## 安装

和普通 DSH 插件一样走 bundle 机制：

1. 把仓库放到任意目录；
2. 在 profile（如 `~/.dsh/profiles/desktop`）的 `package.json` 里：

   ```json
   {
     "dependencies": { "@local/dsh-dock-stats": "link:<仓库绝对路径>" },
     "dsh": { "profile": { "bundles": ["@local/dsh-dock-stats"] } }
   }
   ```

3. 在该 profile 目录执行 `pnpm install`，重启 DSH。

插件由包内 `cordis.patch.yml` 注册；`index.js` 是宿主侧（注册两条只读接口 `/dsh-dock-stats/pressure`、`/dsh-dock-stats/today`），`client.js` 是界面侧（注入 `conversation.input.dock` 与 `conversation.composer.dock` 两个插槽）。

## 配置

| 键 | 默认 | 说明 |
|---|---|---|
| `sessionsRoot` | `~/.dsh/sessions` | 会话日志根目录，「今日费用」扫这里。DSH 数据目录被搬过（例如放到别的盘）时需要显式指定 |

在 profile 的 `cordis.patch.yml` 里写：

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

## License

MIT
