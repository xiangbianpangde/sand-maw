# SAND MAW · 沙海巨噬

**浏览器第三人称沙虫吞噬游戏 | 公开志愿试玩版**

骑乘巨型沙虫，穿越风沙、沿着沙脊漂移腾空，收集香料、吞噬较小的沙虫并不断成长。现在邀请你实际试玩，帮助我们把沙海、动作和手感一点点做得更真实。

[**开始试玩 →**](https://sand-maw.livelypaper64.chatgpt.site)　·　[**反馈问题 / 提出建议 →**](https://github.com/xiangbianpangde/sand-maw/issues/new/choose)

游戏无需注册，也不需要安装客户端。使用支持 WebGL 2 的现代浏览器可体验 3D 场景；加载缓慢或出现黑屏时，可以尝试切换其他画质档位。

## 操作方式

| 动作 | 电脑 | 手机 / 平板 |
| --- | --- | --- |
| 转向 | A / D 或 ← / → | 左侧摇杆 |
| 加速冲刺 | 按住 Space 或鼠标左键 | 按住 SURGE |
| 潜入沙层 | **按住 S 或 ↓；松开浮出** | **按住 DIVE；松开浮出** |
| 漂移 | 按住 Shift 并转向 | 按住 DRIFT 并转向 |
| 主动跃击 | J 或鼠标右键 | 快速双击 SURGE |
| 切换镜头 | C | 点击视角按钮 |
| 暂停 / 继续 | Esc 或 P | 点击暂停按钮 |

潜沙时，虫头和身体会逐步进入沙层，骑手随之下沉；镜头从地表跟踪沙浪。保持按住会消耗能量，耗尽时自动浮出，松开再按才能重新下潜。沙层下无法拾取地表香料、冲刺或跃击。

## 志愿试玩：花 3–5 分钟就能帮到我们

1. **基础操作**：先骑行、转向、收集香料，观察大小不同的沙虫交错运动。
2. **潜沙**：在平地及斜坡上按住潜沙键 2–3 秒，移动并尝试转向，然后松开浮出；观察骑手、虫尾和沙面反馈是否自然。长按至能量耗尽，检查是否顺利自动上浮。
3. **动作体验**：高速冲上沙脊，尝试漂移与跃击，观察腾空、落地、镜头、沙尘与人物动作。
4. **画质与可玩性**：切换电影视角和高位视角；若卡顿或遇到显示问题，再切换标准、流畅 3D 或兼容 2D。
5. **吞噬与成长**：猎食较小沙虫，尝试避开较大沙虫；检查成长反馈、判定距离和难度。

### 什么样的反馈最有帮助？

- **Bug**：哪个操作发生了什么异常？期待出现什么？能否再次复现？
- **玩法和视觉**：最影响沉浸感的一个细节是什么？例如沙面隆起、虫体质感、光照和阴影、骑手与虫背接触、转向、镜头或吞噬反馈。
- **兼容和性能**：只需说明系统、浏览器、当前画质档位，以及是否出现卡顿、黑屏、触屏按键失效或界面遮挡。不必提供个人信息或精确硬件序列号。

反馈入口现已开放。

在 [Issues](https://github.com/xiangbianpangde/sand-maw/issues/new/choose) 选择对应表单。截图或短录屏不是必须的，有则更容易复现；请先裁掉个人信息、账号、通知和其他私人内容。GitHub Issues 是公开的，请不要提交密码、令牌、邮箱、手机号、设备标识或任何隐私信息。

## 当前版本与边界

目前是 **V7 单人研发原型**：玩家与 18 条本地 AI 沙虫竞技，具有三维深度潜沙、沙面压力波、沙浪、入沙/出沙粒子、漂移、自然越丘腾空、成长及吞噬。高档画质使用原创程序化几何、本地 PBR 贴图与方向性地形遮挡。电影画质是研发方向，不代表已达到商用 AAA 游戏画质或其他游戏的完全复刻。

- 默认保持电影 3D；可手动切换其他档位。WebGL 不可用时可能回退到 2D 兼容视图，后者不是完整 3D。
- V7 改进标签避让、骑手接触、虫体风化材质和逆光可读性。已知性能及输入优先级反馈仍需维护者确认后进一步处理。
- 没有在线多人、账号、跨设备排行榜或服务器存档功能。
- 不同手机和电脑的实时性能仍需要广泛测试。特别欢迎移动端、低性能设备和不同浏览器的体验反馈。
- 本项目是独立原创游戏，与任何影视作品、商业游戏或其权利方无隶属、授权或官方关联。未使用参考作品的专有模型、贴图、源码或音乐。

## 本地运行和开发

推荐 Node.js 22.12 或更新的兼容版本，在仓库根目录执行：

```sh
npm ci
npm test
npm run dev
```

打开终端输出的本地地址。构建静态网站：

```sh
npm run build
```

产物为 `dist/`，所有本地图片必须与页面一起托管。生成无需联网加载游戏资源的独立 HTML（依然需要浏览器支持对应的渲染模式）：

```sh
node tools/make-offline-v3.mjs . ../Sand-Maw-offline.html
```

测试时可在游戏 URL 后添加 `?seed=14261226` 固定随机种子，或添加 `&quality=high` 选择画质；支持 `high`、`medium`、`low`、`ultra`、`compat`。也可加 `&qa=1` 开启只读诊断。普通试玩不需要这些参数。

逻辑、渲染及测试代码分别位于 `src/gameplay.js`、`src/visual.js`、`src/desert-v3.js`、`test/` 与 `tests/`。本地贴图来源及哈希见 [PBR 素材来源](src/assets/pbr/CC0-SOURCES.md) 和 [第三方许可说明](THIRD-PARTY-NOTICES.txt)；第三方素材许可不等同于项目整体许可。

---

## English quick start

Sand Maw is an independent, single-player browser-game prototype about riding and growing a giant sandworm in a desert arena.

[Play the game](https://sand-maw.livelypaper64.chatgpt.site) · [Report a bug or suggest improvements](https://github.com/xiangbianpangde/sand-maw/issues/new/choose)

Use **A/D** or the arrow keys to steer; hold **Space** to surge, **S** to dive (release to surface), **Shift** to drift, **J** to jump, and **C** to switch views. On touchscreens, use the joystick and SURGE, DIVE and DRIFT buttons; double-tap SURGE to jump.

We're looking for reports on diving and emerging, movement and collision, sand effects, rider animation, lighting, camera behavior, and browser performance. This is an early prototype, not a finished AAA release. No game account is needed. Please keep any personal information out of public issue reports and screenshots.

## 自动迭代（维护者） / Fresh-session development

`roadmap.md` 是经确认的任务清单；`progress.md` 是测试和验收证据日志。
每轮新 Codex 会话读取两份文件，只领取首个未完成任务，完成改动、测试、构建和对应验收后在 progress.md 追加 CANDIDATE 证据，不修改 roadmap.md。只有独立运行器再次执行测试与构建均成功后，才能将证据改为 PASS 并勾选任务。失败或阻塞时停止，任务不勾选，候选改动留待审查；不自动提交、推送或部署。

在 Linux/macOS 或 Windows WSL 的本地 Git 克隆中安装 Node.js/npm、Python 3.10+ 和 Codex CLI（已登录）。首次运行：

```bash
npm ci
python3 scripts/iterate.py --dry-run
python3 scripts/iterate.py --max-sessions 3
```

默认最多 3 个全新非交互会话，每个最多 15 分钟；无待办、无实现变更、测试失败、验收证据不足或会话异常均停止。可调 `--max-sessions`（1–20）和 `--timeout`（秒）。使用 `codex exec --ephemeral --sandbox workspace-write`，不恢复旧聊天。真实 CLI 会消耗账号对应的 Codex 用量。视觉验收无法完成时须标记 BLOCKED，不以构建成功替代真实试玩。运行前确保没有其他代理在同一工作目录并行修改；维护者复核后才发布。

每轮启动子进程前，运行器在 Git 内部路径写入持久回合日志（Issue #6）。若上轮被强制中止，下次运行先获得锁，再恢复未验证的勾选、记录 BLOCKED 并退出（非零退出码），即使路线图看起来已全部完成；不会启动新会话。候选源码不回滚，候选文档保存在 Git 内部的 `sand-maw-round-*.review.json` 中（可用 `git rev-parse --git-path <文件名>` 定位）。维护者检查这些证据及工作区，确认无遗留子进程后再重试；`--dry-run` 只报告待恢复状态，不修改文件。

仅测试循环控制、不消耗模型会话：

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts/tests -v
```
