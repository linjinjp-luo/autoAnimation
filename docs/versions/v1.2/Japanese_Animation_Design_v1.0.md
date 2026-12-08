# 日语学习动画自动化制作平台 · 技术设计文档

版本 1.2（角色选择与自定义补充） | 需求基线 Japanese_Animation_PRD_v1.0.md

## 1. 实现路线

采用单仓库 TypeScript。CLI 校验剧本和素材，VOICEVOX 适配器生成日语语音，时间轴编译器将剧本镜头指令转换为具体帧区间，Remotion 渲染画面，FFmpeg 合成最终音视频。开发时以两个样例和可替换的测试语音实现端到端验证。锁定经实际验证的 Node、依赖和浏览器版本，在 README 记录 FFmpeg、ffprobe、语音引擎的安装方式及启动命令。Remotion 和语音、字体素材的发行条件在发布前核验。

```mermaid
flowchart TD
  A["剧本 JSON"] --> B["校验与素材解析"]
  M["素材清单"] --> B
  B --> C["日语 TTS 与 WAV 分析"]
  C --> D["时间轴编译"]
  D --> E["Remotion 画面渲染"]
  D --> F["FFmpeg 人声音轨"]
  E --> G["MP4 合成"]
  F --> G
```

| 目录 | 职责 |
| --- | --- |
| src/cli | 参数、运行流程、错误和退出码 |
| src/script | 剧本 Schema、默认值与交叉引用校验 |
| src/assets | 素材清单加载、路径解析和能力校验 |
| src/voice | TTS 适配器、缓存、WAV 归一化和取样 |
| src/timeline | 纯函数编译，接收剧本和已测量音频信息 |
| src/render | Composition、镜头布局、角色图层与字幕 |
| src/export | 渲染调度、FFmpeg、ffprobe 与输出发布 |
| assets / examples / tests | 素材、两份示例与回归验证 |

## 2. 剧本接口

以下示例展示所有首版 beat 类型。验收样片需要扩写至 PRD 规定时长。

```json
{
  "schemaVersion": 1,
  "title": "コンビニで袋をもらう",
  "scenes": [
    {
      "id": "checkout",
      "background": "convenience_store",
      "cast": { "left": "mika", "right": "ren" },
      "beats": [
        {
          "type": "dialogue",
          "speaker": "left",
          "ja": "袋はお付けしますか？",
          "zh": "需要袋子吗？",
          "expression": "smile"
        },
        { "type": "pause", "durationMs": 350 },
        {
          "type": "dialogue",
          "speaker": "right",
          "ja": "はい。一枚お願いします。",
          "zh": "好的，麻烦给我一个。",
          "spokenJa": "はい。いちまい おねがいします。",
          "emotion": "surprised",
          "action": "nod",
          "shot": "reaction_closeup"
        },
        { "type": "insert", "prop": "shopping_bag", "durationMs": 1200 }
      ]
    }
  ]
}
```

| 路径 | V1 规则 |
| --- | --- |
| 根 | schemaVersion 固定 1，title 为非空字符串，scenes 非空。读取 UTF-8，兼容 BOM |
| scene | id 唯一，background 引用背景 ID，cast 的 left、right 引用素材清单中的内置或自定义角色 ID，beats 非空 |
| dialogue | speaker 为 left 或 right。ja、zh 必填。spokenJa 覆盖合成输入，jaReading 可选并替换日文显示行。emotion 可选，支持 neutral、happy、surprised、nervous。expression 可选，支持 neutral、smile、surprised，优先级见第 3.2 节。action 默认 idle，支持 idle、nod、shake_head。shot 默认 counter_two_shot，也可为 reaction_closeup，近景聚焦说话者 |
| pause | durationMs 为 1～10000 的整数。沿用最近一个对话镜头，场景开头用中景。角色回归其常态静止姿势 |
| insert | prop 必须存在，durationMs 为 1～10000 的整数。切换至道具特写，下一句恢复其指定镜头 |
| 通用校验 | 拒绝未知字段、空白必填字符串和不支持的 schemaVersion。素材 ID 区分大小写。错误定位使用 JSON Pointer |

字幕宽度按实际字体测量。每种语言最多两视觉行，长句优先在标点断开，必要时按字素断行。溢出在配音前报错，要求拆分台词。随项目提供许可允许分发的中日字体，固定画面安全边距。

## 3. 素材与渲染

资产根目录为 manifest.json 所在目录。characters、backgrounds、props 为按 ID 索引的对象。角色支持分层 PNG 和单张 PNG，定义见第 3.3 节。背景记录 base 和可选 foreground，道具记录 image。voiceKey 在声音目录中映射到语音引擎的样式与速度。素材路径相对清单，解析后的文件须位于资产根目录内。

镜头按固定 1920×1080 坐标布局。柜台镜头由背景、角色、柜台前景及字幕依次叠放。特写放大单个角色并保持头部完整，道具插镜居中展示。点头、摇头依据当前帧和枢轴计算，持续时间最多 0.45 秒，短台词按可用时长压缩。场景和镜头硬切。字幕在画面坐标渲染，独立于缩放。渲染计算仅依赖时间轴、素材和帧号，预览与导出采用同一套逻辑。

### 3.1 跨集角色档案

将 `assets/character_profiles.json` 作为编剧资料，按稳定角色 ID 索引，与 manifest.json 中的角色 ID 对应。外观描述用于编剧和美术参考，实际贴图和声音仍从素材清单与声音配置加载。两份示例剧本共用同一份档案。示例条目如下。

```json
{
  "schemaVersion": 1,
  "characters": {
    "mika": {
      "displayName": "美香（みか）",
      "appearance": "深棕色短发，绿色围裙",
      "traits": ["亲切", "细心"],
      "speech": {
        "register": "polite",
        "habits": ["多用です・ます体", "确认需求后再提建议"],
        "examplesJa": ["袋はお付けしますか？", "もう一度ご説明しますね。"]
      }
    }
  }
}
```

档案要求 displayName、appearance 为非空文本，traits、speech.habits、speech.examplesJa 为至少有一项的非空字符串数组。speech.register 支持 polite、casual、mixed。提供档案时校验版本、字段和角色 ID。四个内置角色均有档案，自定义角色的档案可选。人工编剧或外部编剧 AI 读取该文件，并用同一角色 ID 写入 cast。档案文本参与编剧和审片，渲染流程直接读取已填写的 ja、spokenJa 和 zh。

### 3.2 单集情绪和动作

| emotion | 默认 expression |
| --- | --- |
| neutral | neutral |
| happy | smile |
| surprised | surprised |
| nervous | neutral |

首版用现有表情素材支持 nervous 标签，编剧可同时指定恰当的动作或表情。编译器按显式 expression、emotion 映射、neutral 的顺序确定表情。动作始终来自显式 action，省略时用 idle。每条台词独立解析，状态不传到下一条。编译后的对话事件保留 emotion（缺省为 neutral）、解析后的 expression 与 action。分层角色据此切换表情，单图角色使用原始图片。非法枚举或分层角色缺少所需表情素材时，在调用 TTS 前按 JSON Pointer 报错。剧本 schemaVersion 仍为 1。

### 3.3 内置角色与单图自定义

内置分层角色为 `mika`（美香）、`ren`（蓮）、`aoi`（葵）和 `haru`（陽），默认 voiceKey 分别为 `mika`、`ren`、`sayo`、`kotaro`。角色预览见 [角色预览图](../../../assets/character-preview.png)。同一场景可以混用两种素材，两侧通过 `cast.left` 和 `cast.right` 选角，台词的 `speaker` 照常指向方位。`voiceOverrides` 优先于角色默认声音。

| 素材模式 | 清单字段 | 渲染规则 |
| --- | --- | --- |
| 分层 PNG | `voiceKey`、`width`、`height`、`body`、`headPivot`、`expressions`、`mouths` | 各层使用同一透明画布。表情与口型分层切换，点头和摇头围绕头部枢轴执行 |
| 单图 PNG | `voiceKey`、`image` | 图片按原比例放入角色区域，中景和近景使用各自的尺寸与位置。点头或摇头变换整张图片。递礼示意中的头像位置使用同一图片 |

单图角色在清单中可写为 `"my_actor": {"image":"portraits/my-actor.png","voiceKey":"ren"}`。建议使用已裁好的透明背景半身图，渲染按原图保留背景和表情。校验检查 PNG 路径、文件签名、可解码性和资产目录边界。分层模式还校验各层画布尺寸和枢轴位置。打包时两种素材均由受控任务目录提供给 Remotion。

## 4. 音频与时间轴

1. 每条 dialogue 调用语音接口，输入 spokenJa 或 ja，加角色声音配置，产出 WAV。归一化为 48kHz、单声道、16-bit PCM。缓存键包含适配器、引擎标识或手动缓存版本、声音、速度、合成文本和归一化版本。验证缓存 WAV 有效，成功后原子写入。使用独立任务临时目录。
2. 时间轴使用 30fps 全局绝对帧，统一半开区间 [startFrame, endFrame)。顺序累加整数帧。48kHz 每视频帧对应 1600 采样。音频长 N 个采样时，对话占 ceil(N/1600) 帧，最后一帧补静音。pause 和 insert 使用 ceil(durationMs × 30 / 1000)。场景时长为各 beat 帧数之和。
3. 逐帧计算 WAV 的 RMS，静音归 closed，其余按归一化音量在 small、open 中切换。初始实现可使用全句峰值的 0.15、0.45 作为两个相对阈值，并加绝对静音下限。全静音一律 closed，收尾补零，实测后调整参数。仅当前说话者改变口型。
4. timeline.json 记录 schemaVersion、fps、width、height、totalFrames、scenes。每场包含 id、区间、background、cast 和 events。每个 event 含 beatIndex、type、起止帧及对应的镜头、角色状态、道具引用。对话事件额外含 audioPath、sampleCount、字幕文本及每帧 mouthFrames。口型数组按 event 局部帧索引，其余事件时间使用全局帧。
5. Remotion 渲染无声视频，FFmpeg 按同一时间轴建立 48kHz 人声轨。每句音频尾部补齐至整帧，停顿和插镜填静音，依序拼接。将 AAC 音轨与 H.264/yuv420p 视频封装。ffprobe 检测分辨率、帧率、编码和音轨，最后抽查句尾。完整成片先写临时目录，验证通过后发布至目标路径，无效输出保留诊断信息。

## 5. CLI 与故障行为

```text
npm run cli -- validate examples/episode-01.json --assets assets/manifest.json
npm run cli -- render examples/episode-01.json --assets assets/manifest.json --out out/episode-01.mp4
npm run cli -- characters --assets assets/manifest.json
```

render 执行与 validate 相同的前置检查。时间轴放在目标 MP4 同目录下的 <视频名>.timeline.json，供调试，音频引用相对受控工作目录。CLI 参数通过进程参数数组传给外部工具，以兼容 Windows 盘符、空格与中文路径。默认同一输出路径仅允许一个渲染任务，使用独占锁并在正常退出时清理。重复成功渲染允许替换既有文件。目标文件被其他程序占用时保留既有文件并返回错误。

渲染器默认等待浏览器 30 秒。低速主机可通过 `REMOTION_BROWSER_TIMEOUT_MS` 延长等待，单位为毫秒。该值用于 Remotion 选择合成和渲染画面两个阶段，浏览器超时仍返回渲染失败退出码 4。

`characters` 默认读取 `assets/manifest.json`，可用 `--assets` 选择其他清单。每行依次输出角色 ID、显示名称、素材类型（`layered` 或 `image`）和默认 voiceKey。省略档案时显示名称使用 ID。

| 退出码 | 含义 |
| --- | --- |
| 0 | 校验或渲染成功 |
| 2 | 参数、JSON、素材或字幕校验失败 |
| 3 | 按台词报告 TTS、缓存读取恢复失败或 WAV 处理错误 |
| 4 | 浏览器渲染、FFmpeg、探测或写出失败 |

日志至少包含阶段、场景 ID、beat 索引和失败原因。TTS 超时默认 30 秒，网络暂时错误最多重试一次，参数错误直接返回。缓存损坏按未命中处理。

## 6. 开发任务与完成条件

1. 建立仓库、CLI、Schema、资产清单和两名角色的跨集档案，编写两份原创便利店剧本。先通过合法输入和未知角色、背景、动作的测试。
2. 使用固定 WAV 测试时序编译。覆盖两场景全局帧、非整帧音频、暂停、插镜、改长第一句后重排及静音闭嘴。
3. 完成角色贴图、动作、三个镜头与字幕渲染。用测试音频跑通 MP4 导出，抽查片头、台词边界、近景和道具帧。
4. 接入真实日语配音，验证两种声音和读音覆盖。测试超时、缓存重用和重试，确认失败保留旧片。
5. 从干净检出按 README 运行 PRD 的 AC-01～14。交付源码、素材清单与素材署名、可运行示例、两份样片和实际验收记录。

## 7. V1.2 剧本扩展与执行规则

保留 schemaVersion 1。以下新字段均为可选。旧剧本继续按原有默认镜头和语音配置执行。

| 位置 | 字段与行为 |
| --- | --- |
| scene | locationTag 与背景清单的 locationTags 精确匹配，缺省时仅校验背景及支持的镜头。voiceOverrides 对 left 或 right 指定 voiceKey，优先于角色默认 voiceKey |
| 语音目录 | voiceKey 对应 provider、speaker/style 标识、速度、ageGroup（adult/childlike）、voicePresentation（masculine/feminine/neutral）。目录需经真实试听确认后交付，四种常用年龄与声线组合须各有经验证的预设 |
| dialogue | teaching 可指定一个词汇事件，字段为 term、reading、zh、pos（noun/verb/adjective）、trigger（line_start/line_end）、durationMs、effect、可选 prop |
| effect | card 显示词卡。prop_closeup 要求 prop，居中放大道具。action_demo 使用预设 handoff，要求 prop，播放道具从发出者移向接收者。size_compare 要求 prop，按两种尺寸并排展示同一道具 |
| 素材清单 | 背景声明 locationTags、supportedShots 及可选 foreground。新增 reception_room 与 family_photo、embroidered_handkerchief。会客布局按前景配置决定是否绘制桌台 |

首版允许台词首尾触发。line_start 的效果与对话并行，时长截到该对话末帧；教学特写或示意在独立画面区显示，底部字幕继续显示，说话者口型仍按原时间轴更新。line_end 在该句之后插入独立教学镜头并填静音，后续 beat 顺延。durationMs 为 200～5000 的整数，仍向上量化到整帧。词卡使用独立的安全区域与宽度校验。示意镜头采用确定性的贴图变换，预览和视频共用实现。

```json
{
  "type": "dialogue",
  "speaker": "right",
  "ja": "家族の写真です。",
  "zh": "这是我家人的照片。",
  "teaching": {
    "term": "写真",
    "reading": "しゃしん",
    "zh": "照片",
    "pos": "noun",
    "trigger": "line_end",
    "durationMs": 1200,
    "effect": "prop_closeup",
    "prop": "family_photo"
  }
}
```

CLI 增加 `voices` 列出声音预设及标签，并支持 `preview-voice --voice <voiceKey> --text <日语> --out <wav>`。试听与正式渲染调用同一个适配器及参数解析。开跑前验证被选预设是否可用，错误中给出实际 voiceKey。VOICEVOX 作为默认适配器，用测试 WAV 跑自动回归，并单独通过真实引擎完成正式样片验收。任何声音类别缺少合适的预设，都要如实记为该项验收未通过。

## 8. Windows、Linux 与部署

### 8.1 本地开发与使用

同一套 TypeScript/Node 源码。支持 Windows 11 原生运行，Linux 用于开发、持续集成和未来部署。开发者可在 Windows 用 VS Code 加 Codex 或 Claude Code 打开仓库，也可在 Linux 或 WSL2 开发。分平台安装 Node、可供 Remotion 使用的 Chromium、FFmpeg/ffprobe 及 VOICEVOX 引擎。应用通过引擎 URL 配置连接语音服务。两平台安装和试运行步骤见 [部署与操作手册](../../Deployment_and_Usage.md)。使用 Node 处理路径、临时文件与子进程参数，测试带空格及中文的工作路径。

```text
npm ci
npm test
npm run cli -- validate examples/family-gift.json --assets assets/manifest.json
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out out/family-gift.mp4
```

这些是实现后交付的命令。validate 供单独排错。render 运行完整的校验、配音、编译、画面渲染、合成和检查流程，无需先手工执行 validate。

### 8.2 后续多人服务

抽出可供 CLI 和服务共同调用的 renderEpisode 入口，输入剧本、受控素材目录和输出位置。CLI 与未来 Web API 共享剧本校验、语音适配器和时间轴编译器。服务版可先在单台 Linux 服务器部署 Web/API、独立渲染 worker、任务数据库及受控存储，之后按队列负载扩 worker。

浏览器登录后上传 JSON，API 校验并创建任务，立即返回 job ID。页面轮询 queued、running、succeeded 或 failed，并可下载本人已完成的 MP4。worker 读取任务，独立目录执行 renderEpisode，进程失败记录诊断并释放并发名额。持久化 job ID 和状态，超时可标记失败重试，同一任务的重试不会覆盖其他人的文件。每个用户只能访问自己的任务、私有素材与产物。初期只允许服务器登记的素材 ID，限制文件大小、台词长度、片长和并发。使用进程参数数组调用渲染工具，保持运行目录与外部网络访问受控。

正式对外服务前，用实际样片测量 CPU、内存、磁盘和渲染耗时，再定并发；核验渲染器、语音引擎、具体声库、字体和素材的商用及分发条件。V1.2 验收聚焦本地 CLI，Web 服务、账号与队列作为独立交付阶段。

## 9. 发给 Codex 或 Claude Code 的启动指令

> 阅读 docs/ 下的 V1.2 需求文档和技术设计。先检查仓库和可用依赖，在当前仓库开始实现跨平台 TypeScript CLI。第一步实现 schema、素材清单、声音目录、validate 和两份示例剧本。第二步以固定 WAV 跑通时间轴、三类词汇效果和 MP4 输出。第三步接入真实 VOICEVOX、声音试听，并用同一个渲染入口完成两份 1080p 样片。第四步运行 AC-01～14，记录命令、ffprobe 输出及 Windows 和 Linux 的实际验证结果。AC-14 另验证角色列表和单图混排。输出可运行源码、素材和 README。角色档案交给编剧参考，渲染只执行 JSON、素材配置及确定规则。保留 V1.1 剧本兼容性。先完成本地版和可复用的 renderEpisode，再做多人服务。环境缺失时，先完成不依赖该环境的工作，逐项注明剩余验证所需条件。

## 修订记录

- V1.1 增加跨集角色档案、性格和说话习惯、单集情绪与动作的字段规则及验收。
- V1.2 增加声音目录与试听、背景匹配、词汇效果、跨平台执行和 Linux 多人服务设计。
- V1.2 角色补充细化角色清单、单图渲染与 `characters` 命令，增加 AC-14。
