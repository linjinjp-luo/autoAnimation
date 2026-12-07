# V1 交付与验收

本页记录 V1 当时的导出规格与验证结果。更新后的样片规格和验收见 [V1.2 交付与验收](V1.2_delivery.md)。

实际验证平台为 Windows 11 25H2（26200.9974），使用 Node.js 22.16.0、npm 10.9.2、Remotion 4.0.387、Chrome 157.0.8103.81、FFmpeg/ffprobe 8.1 essentials、VOICEVOX Engine 0.26.2 Windows CPU。仓库当时无提交历史。复验使用只复制源码、锁文件、素材与样例的新目录，重新执行 `npm ci` 安装依赖，然后运行测试和 CLI。Linux 命令见 README，Linux 实机验收待补。

## 样片

| 样片 | ffprobe 原始 JSON | 帧数 | 时长 | 视频流 | 音频流 |
| --- | --- | ---: | ---: | --- | --- |
| [第一集 MP4](../deliverables/episode-01.mp4) | [第一集探测结果](../deliverables/episode-01.ffprobe.json) | 1104 | 36.800 秒 | H.264, 1920×1080, 30/1 fps, yuv420p | AAC-LC, 48000 Hz, 单声道 |
| [第二集 MP4](../deliverables/episode-02.mp4) | [第二集探测结果](../deliverables/episode-02.ffprobe.json) | 1064 | 35.467 秒 | H.264, 1920×1080, 30/1 fps, yuv420p | AAC-LC, 48000 Hz, 单声道 |

声音署名为 **VOICEVOX:四国めたん**、**VOICEVOX:玄野武宏(CV:ガロ)**，具体许可和字体署名见 README。

## 复验命令

本机使用仓库 `.local/node-v22.16.0-win-x64` 下的便携版 Node。若当前 PowerShell 尚未找到 npm，可先执行 `$env:Path = "$(Resolve-Path .local/node-v22.16.0-win-x64);$env:Path"`。本机的语音引擎位于 `.local/voicevox/windows-cpu/run.exe`，启动参数见 README。

```powershell
npm ci
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm test
npm run cli -- validate examples/episode-01.json --assets assets/manifest.json
npm run cli -- validate examples/episode-02.json --assets assets/manifest.json
npm run cli -- render examples/episode-01.json --assets assets/manifest.json --out deliverables/episode-01.mp4
npm run cli -- render examples/episode-02.json --assets assets/manifest.json --out deliverables/episode-02.mp4
ffprobe -v error -show_streams -show_format -of json deliverables/episode-01.mp4
ffprobe -v error -show_streams -show_format -of json deliverables/episode-02.mp4
```

四项自动测试涵盖 UTF-8 BOM、双样例、JSON Pointer、输入错误阻断 TTS、长字幕换行和溢出、整数帧时序、表情覆盖、非整帧 WAV、静音闭嘴、临时 HTTP 错误重试、永久 HTTP 错误直接返回、缓存复用、损坏缓存修复，以及超时保留输出。

另使用 Windows 文件句柄占用一份旧 MP4，验证渲染任务在替换时返回退出码 4，已有视频与时间轴的 SHA-256 均保持一致。通过含中文和空格的剧本、输出路径完成了测试音导出和一次真实配音恢复。

## 实现决策

- CLI 延用设计的 `validate` 和 `render` 调用形式。附加可选参数 `--voice fixture` 和 `--voice-config`，默认使用 VOICEVOX。MP4 写入剧本标题及对应的配音署名。参数和声音配置示例见 README。
- 字幕在前置校验和出图时共用 Canvas 和项目字体。Remotion 把预排版字幕绘制到固定画面坐标，与角色或背景的镜头缩放无关。
- 项目按时间轴拼接归一化 PCM 并补齐整帧静音，FFmpeg 封装 AAC 并复用 Remotion 产生的 H.264。MP4 封装时钟使用 48000，以精确保留 AAC 轨的整帧采样长度。
- 时间轴中的 WAV 路径相对输出目录，并保留于任务目录。任务工作文件属于本地诊断数据。两份示例共用同一份角色档案、图层和默认声音绑定。

## 逐项验收

| 用例 | 验收结果 |
| --- | --- |
| AC-01 首片 | 通过导出与关键画面检查。第一集以真实 VOICEVOX 声音合成 11 句，时间轴 1104 帧，36.800 秒。第 0 帧确认双人柜台与双语字幕，第 210 和 216 帧确认点头变化，第 384 和 542 帧分别确认惊讶近景和购物袋插镜。 |
| AC-02 复用 | 通过。第二集沿用 `mika`、`ren`、`convenience_store`、`shopping_bag`，真实合成 10 句并导出 1064 帧，35.467 秒。运行时只更换剧本。 |
| AC-03 改稿同步 | 通过。首句扩写为「いらっしゃいませ。温かいお弁当もありますから、どうぞご覧ください。」并重新真实合成。首句从 57,856 增至 254,464 采样，字幕与口型从 `[0, 37)` 延至 `[0, 160)`，日文字幕由一行变两行。逐项确认其余起止帧均顺延 123 帧，第二场从 599 移到 722。改稿成片 40.900 秒，各事件区间相邻且无重叠，AAC 解码与源 WAV 的台词尾部最低相关系数为 0.9968。 |
| AC-04 错误定位 | 通过。未知角色、未知背景、非法动作和超长字幕分别返回退出码 2，指向 `/scenes/0/cast/left`、`/scenes/0/background`、`/scenes/0/beats/0/action`、`/scenes/0/beats/0/zh`。回归测试用可计数的接口确认输入错误在 TTS 前终止。 |
| AC-05 TTS 中断 | 通过。对已存在的 MP4 模拟单次 220 ms 超时并重试一次，退出码 3，日志标明 `checkout` 的第 0 个 beat 和 `/audio_query`。MP4 与时间轴哈希一致，锁已释放。切回真实引擎并复用已生成的真实语音缓存后，重跑正常发布两份文件。另以模拟接口覆盖恢复后的重新合成。 |
| AC-06 日文读音 | 已验证真实合成和字幕分离。第一集 `00:12.800–00:17.400` 的合成输入含「さんえん」「いちまい」，VOICEVOX 返回的假名含「サンエン」「イチマイ」，本地 Whisper 从 WAV 识别出「3円」「1枚」。画面字幕仍显示「三円」「一枚」。听辨重音及发音的人工复核待完成。 |
| AC-07 文件检查 | ffprobe 格式、抽帧和 AAC 解码检查通过。两片 AAC 轨在容器中的长度分别为 1,766,400 与 1,702,400 采样，与视频长度精确对应。逐句解码比对源 WAV，句尾最低相关系数分别为 0.9974 和 0.9978。本地 Whisper 从两份 MP4 识别出全部台词。抽查双语字幕、动作、近景、插镜与台词切换。人工逐段试听待完成。 |
| AC-08 角色连续性 | 通过。两集使用同一套美香和蓮的图层、档案和 VOICEVOX 声音。第一集招呼和第二集误会后的道歉均沿用美香的礼貌语体。第二集 `mistake` 的 `beatIndex: 5` 切到美香惊讶近景和点头，随后停顿恢复常态。 |
| AC-09 表演覆盖与兼容 | 通过。固定 WAV 回归及实际时间轴显示，省略 `emotion` 时使用旧默认值，有 `emotion: happy` 时映射为 `smile`，有显式 `expression: neutral` 时由显式值覆盖。命令行对 `angry` 返回 2 并指向 `/scenes/0/beats/0/emotion`。 |
