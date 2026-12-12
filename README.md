# 日语学习动画工作台

用 UTF-8 JSON 剧本、原创分层 PNG 和本机 VOICEVOX 生成 1920×1080、30 fps、H.264/AAC 的便利店教学动画。剧本格式见 [V1.2 技术设计](docs/versions/v1.2/Japanese_Animation_Design_v1.0.md)，可从 [第一集](examples/episode-01.json) 或 [第二集](examples/episode-02.json) 开始。编剧可在写作时读取 [角色档案](assets/character_profiles.json)。

V1.3 在仓库根目录执行 `npm run web`，然后打开 [本地工作台](http://127.0.0.1:4173/)。可从「打开样例」体验三人场景、声线试听、角色表演和视频生成。AI 服务和共享角色素材由管理员在独立的运营页面配置，首次设置与访问方式见 [运营管理手册](docs/Deployment_and_Usage.md#初次设置运营管理员密码)。

样片、声音试听和验收状态见 [V1.2 交付与验收](docs/V1.2_delivery.md)。

各版本配套的需求、设计和验收见 [文档版本索引](docs/README.md)。

首次安装、启动配音服务和制作视频可参照 [简明部署与操作手册](docs/Deployment_and_Usage.md)。已安装 Docker 时，可在仓库根目录运行 `docker compose up -d --build`，在 Linux 容器中同时启动工作台和 VOICEVOX，详见 [用 Docker 运行](docs/Deployment_and_Usage.md#用-docker-运行可选)。

## 环境

- 安装 Node.js **22.16.0**，使用随附的 npm **10.9.2**。运行 `npm ci` 安装锁定依赖。画面渲染使用 Remotion **4.0.387**。本次验证使用 Chrome **157.0.8103.81**。设置 `CHROME_PATH` 指向已安装浏览器可避免首次下载 Chromium。 [Node.js 22.16.0](https://nodejs.org/dist/v22.16.0/)
- 安装包含 `ffmpeg` 和 `ffprobe` 的 FFmpeg。添加两条命令到 PATH，或者分别设置 `FFMPEG_PATH`、`FFPROBE_PATH`。本次使用 Windows FFmpeg **8.1 essentials**。 [FFmpeg 下载](https://ffmpeg.org/download.html)
- 下载与系统匹配的 VOICEVOX Engine **0.26.2**。Windows 可解压官方 CPU 包后运行 `run.exe --host 127.0.0.1 --port 50021`。Linux 可解压 CPU 包运行 `./run` 并传入同样参数。访问 `http://127.0.0.1:50021/version` 检查启动。字幕字体随仓库提供。 [VOICEVOX 官方发布](https://github.com/VOICEVOX/voicevox_engine/releases/tag/0.26.2)

## Windows 11

在仓库根目录运行。Windows PowerShell 对应的 Chrome 路径按本机安装位置填写。

```powershell
npm ci
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm test
npm run cli -- validate examples/episode-01.json --assets assets/manifest.json
npm run cli -- render examples/episode-01.json --assets assets/manifest.json --out out/episode-01.mp4
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out out/family-gift.mp4
ffprobe -v error -show_streams -show_format -of json out/episode-01.mp4
```

## Linux

以 Ubuntu 或 Debian 为例，使用对应架构的 Node.js 22.16.0、Chrome/Chromium 和 VOICEVOX 0.26.2 CPU 包。可用 `sudo apt-get install ffmpeg` 安装 FFmpeg 与 ffprobe，也可将已安装的 8.1 二进制放入 PATH，如需对照本次 Windows 验证版本。解压语音引擎并在其目录运行 `./run --host 127.0.0.1 --port 50021`。另开终端执行下列命令。

```bash
export CHROME_PATH=/usr/bin/google-chrome
node --version
npm ci
npm test
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out out/family-gift.mp4
ffprobe -v error -show_streams -show_format -of json out/family-gift.mp4
```

按实际路径设置 `CHROME_PATH`，例如 `/usr/bin/chromium`。两平台都可以先运行 `npm run build`，再用 `node .build/src/cli/index.js` 加相同参数。

## 角色选择与自定义

内置四个分层角色 `mika`（美香）、`ren`（蓮）、`aoi`（葵）、`haru`（陽），以及扁平动物风格的 `mei`（羊）和 `tanu`（狸）。打开 [角色预览图](assets/character-preview.png) 和 [动物角色预览](assets/animal-preview.png) 比较外观，或运行 `npm run cli -- characters` 查看角色 ID、素材类型和默认声音。使用自己的清单时加 `--assets 路径/manifest.json`。

在每个场景的 `cast` 中按 ID 选角。台词的 `speaker` 仍然填写 `left` 或 `right`，同一角色 ID 可以跨场景使用。

```json
"cast": { "left": "aoi", "right": "haru" }
```

自定义角色时，把 PNG 放在素材清单同目录或其子目录，推荐使用裁好的透明背景半身图。在素材清单的 `characters` 中添加一个独立 ID，并在剧本里引用它。下面是新增角色的配置片段。

```json
"my_actor": { "image": "portraits/my-actor.png", "voiceKey": "ren" }
```

单图角色可配音、切近景和播放整张图的点头或摇头动效。分层角色可以额外切换表情并按声音变化更新口型，素材结构可参考内置角色。分层角色还可在清单中声明 `poses`（挥手、欢呼、扶额、托腮），在工作台的「动作与镜头」页配合鞠躬、入场退场等动作和汗滴、想法气泡等特效使用，规则见 [技术设计 10.5](docs/Japanese_Animation_Design_v1.0.md#105-角色姿势表演特效与入退场表演第一期)。同一外观可通过 `voiceOverrides` 配合不同的声音。

## 声音选择与试听

```text
npm run cli -- voices
npm run cli -- voices --age-group childlike --voice-presentation masculine
npm run cli -- preview-voice --voice kotaro --text "こんにちは。写真を一枚お見せします。" --out out/kotaro.wav
```

使用 `voiceOverrides.left` 或 `voiceOverrides.right` 在单场内覆盖声音。试听和出片共用同一适配器、样式编号、速度和缓存。可在 `validate` 时核对预设键，`render` 和 `preview-voice` 会进一步校验真实引擎是否提供指定的样式。声线分类是选音标签，具体听感以试听为准。

## 剧本与导出

[会客示例](examples/family-gift.json)展示背景地点匹配、道具特写、递礼动作、大小对比和词卡。`line_start` 教学窗口与对白并行，最长到台词末帧。`line_end` 添加带静音的独立镜头。

- 默认配音使用 VOICEVOX。用 `--voice-config 路径.json` 覆盖 [默认声音配置](assets/voices.json)。以角色的 `voiceKey` 索引 `voices`，配置 `speaker`、`speed` 和可选的 MP4 署名 `credit`。可在配置根对象设置 `baseUrl`、`timeoutMs`（默认 30000）和 `cacheVersion`。`VOICEVOX_URL` 优先于配置地址。手动设置缓存版本后，升级引擎或模型时同步更新该值。
- 加 `--voice fixture` 可在配音服务关闭时验证画面和同步。该模式生成确定性的测试音，不含日语语音。`ANIMATION_CACHE_DIR` 可覆盖默认的 `.animation-cache/`。
- 发布时在 MP4 旁生成 `<视频名>.timeline.json`。时间线中的 `audioPath` 相对该 JSON 所在目录，指向 `.animation-work/job-*/audio/` 中的 WAV。保留诊断所需的任务目录。异常中止后，如果确定没有同目标的任务在运行，可移除其 `.mp4.lock` 再试。
- 出片时将人声铺至左右声道并做响度处理。含对白的任务还会解码检查有效信号，检查不通过时退出码为 `4`。`deliverables/` 提供可单独播放的样片 MP3，用于对照播放器中的声音。
- 退出码 `0` 表示成功，`2` 表示输入校验失败，`3` 表示台词合成或 WAV 处理失败，`4` 表示画面渲染、合成、探测或写出失败。错误日志包含失败阶段，台词错误附剧本位置。

## 素材署名

美香、蓮、葵、陽、羊、狸、便利店、会客室、办公室、柜台、办公桌、购物袋、照片、手帕、体温计和示例剧本为本项目原创。PNG 随仓库提供，也可用 `python tools/draw_assets.py` 和 Pillow 10.2.0 重建。字幕使用 Google Fonts 的 Noto Sans JP 和 Noto Sans SC，分别随附 SIL OFL 1.1 许可。 [Noto Sans JP](https://github.com/google/fonts/tree/main/ofl/notosansjp) · [Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc)

样片与试听按实际使用的预设署名，完整名单见 [声音目录](assets/voices.json)。MP4 也在 comment 中记录对应署名。发布样片或转发试听时一并保留署名与原音源使用条款。更换声音时按对应音源条款署名，并核对自身的 Remotion 使用许可。 [VOICEVOX 条款](https://voicevox.hiroshiba.jp/term/) · [四国めたん](https://voicevox.hiroshiba.jp/product/shikoku_metan/) · [VirVox 声库条款](https://www.virvoxproject.com/voicevoxの利用規約) · [小夜/SAYO 条款](https://316soramegu.wixsite.com/sayo-official/guideline) · [Remotion 许可](https://www.remotion.dev/pricing)
