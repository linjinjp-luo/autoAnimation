# 日语学习动画自动化制作平台 · 技术设计文档

版本 1.3（本地可视化制作与角色表演） | 需求基线 Japanese_Animation_PRD_v1.0.md

[版本索引](README.md) · [对应 V1.3 PRD](Japanese_Animation_PRD_v1.0.md) · [上一版 V1.2 设计](versions/v1.2/Japanese_Animation_Design_v1.0.md)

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

## 2. V1.2 剧本接口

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

内置分层角色为 `mika`（美香）、`ren`（蓮）、`aoi`（葵）和 `haru`（陽），默认 voiceKey 分别为 `mika`、`ren`、`sayo`、`kotaro`。角色预览见 [角色预览图](../assets/character-preview.png)。同一场景可以混用两种素材，两侧通过 `cast.left` 和 `cast.right` 选角，台词的 `speaker` 照常指向方位。`voiceOverrides` 优先于角色默认声音。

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

同一套 TypeScript/Node 源码。支持 Windows 11 原生运行，Linux 用于开发、持续集成和未来部署。开发者可在 Windows 用 VS Code 加 Codex 或 Claude Code 打开仓库，也可在 Linux 或 WSL2 开发。分平台安装 Node、可供 Remotion 使用的 Chromium、FFmpeg/ffprobe 及 VOICEVOX 引擎。应用通过引擎 URL 配置连接语音服务。两平台安装和试运行步骤见 [部署与操作手册](Deployment_and_Usage.md)。使用 Node 处理路径、临时文件与子进程参数，测试带空格及中文的工作路径。

```text
npm ci
npm test
npm run cli -- validate examples/family-gift.json --assets assets/manifest.json
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out out/family-gift.mp4
```

这些是实现后交付的命令。validate 供单独排错。render 运行完整的校验、配音、编译、画面渲染、合成和检查流程，无需先手工执行 validate。

### 8.2 后续多人服务

CLI、V1.3 本地工作台和未来多人服务共享 `renderEpisode`、剧本校验、语音适配器和时间轴编译器。多人服务可先在单台 Linux 服务器部署 Web/API、独立渲染 worker、任务数据库及受控存储，之后按队列负载扩 worker。

浏览器登录后上传 JSON，API 校验并创建任务，立即返回 job ID。页面轮询 queued、running、succeeded 或 failed，并可下载本人已完成的 MP4。worker 读取任务，独立目录执行 renderEpisode，进程失败记录诊断并释放并发名额。持久化 job ID 和状态，超时可标记失败重试，同一任务的重试不会覆盖其他人的文件。每个用户只能访问自己的任务、私有素材与产物。初期只允许服务器登记的素材 ID，限制文件大小、台词长度、片长和并发。使用进程参数数组调用渲染工具，保持运行目录与外部网络访问受控。

正式对外服务前，用实际样片测量 CPU、内存、磁盘和渲染耗时，再定并发；核验渲染器、语音引擎、具体声库、字体和素材的商用及分发条件。V1.2 验收聚焦本地 CLI，Web 服务、账号与队列作为独立交付阶段。

### 8.3 Docker Compose 本地容器

仓库根目录的 `docker-compose.yml` 在 Linux 容器中运行工作台，`voicevox` 服务使用官方 `voicevox/voicevox_engine:cpu-0.26.2` 镜像，`app` 由 `docker/Dockerfile` 构建（Node 22.16、Google Chrome、FFmpeg、socat 及 CJK 字体），通过 `VOICEVOX_URL=http://voicevox:50021` 访问语音服务。服务进程仍只监听容器内回环地址，`docker/entrypoint.sh` 用 socat 将容器端口 14173、14174 转发到 4173、4174；宿主机只映射到 `127.0.0.1:4173`、`127.0.0.1:4174`，浏览器以 `localhost` 访问时 Host 校验不变，运营端仍只能从本机或端口转发访问。

成片、运营账户与配音缓存分别保存在数据卷 `out`、`admin`、`cache`，重建镜像不丢失。素材和代码在构建时复制进镜像，修改后执行 `docker compose up -d --build`。`.dockerignore` 排除 `node_modules`、构建产物、`deliverables` 和 `examples/*.mp4` 参考视频。

## 9. V1.3 本地可视化工作台

### 9.1 仓库现状与复用入口

| 现有入口 | 现状与接入方式 |
| --- | --- |
| `package.json`、`src/cli/index.ts` | V1.2 基线的用户入口为 CLI。V1.3 的本地工作台使用 TypeScript、Node 和 React，Remotion 继续负责画面输出。 |
| `src/export/prepare.ts`、`src/script/schema.ts` | `prepareEpisode` 已汇总 Schema、资产引用、字幕和声线检查。提取可接收浏览器对象或文件输入的公共校验入口，继续使用同一 Zod Schema 与字段路径。 |
| `src/assets/index.ts`、`assets/manifest.json` | 现有角色支持分层或单 PNG，清单已有背景、兼容镜头、前景和道具。目前分层角色有头部枢轴、表情和口型。眼部帧、手臂部件和手部挂点在本轮扩展。 |
| `src/voice/index.ts`、`src/export/index.ts` | 浏览器试听与 CLI 复用声音目录和适配器。视频调用现有 `renderEpisode`、输出锁、FFmpeg/ffprobe 检查和安全发布。 |
| `src/timeline/index.ts`、`src/render/index.tsx` | 现有时间轴以真实配音长度算帧，支持单一说话侧动作、说话者近景、道具插镜及教学示意。扩展为同一帧驱动双方身体、道具与镜头。现有教学递礼示意作为旧剧本兼容路径。 |

### 9.2 本地页面和任务服务

本地 Node 进程默认在回环地址提供 React 页面及同源接口。工作台提供「打开样例」「导入剧本」「AI 生成剧本」「保存草稿」「导出 JSON」「生成视频」入口。场景编辑区管理选角、背景、地点和声线。台词编辑区允许用户主动修改日语原文、翻译和读音覆盖，提供试听及教学绑定，并通过角色动作、镜头、道具控件编辑指令。能力及不支持原因从服务端素材目录读取。

服务端返回已校验的素材 ID、预览媒体和能力。用户上传的 PNG 由服务端分配文件名并放在受控素材目录。草稿保存、视频任务和下载基于受控目录及服务端分配的 ID，浏览器提交结构化数据和上传内容。渲染开始时保存已确认的剧本快照，任务运行期间的编辑存入新的草稿状态。任务状态从 `renderEpisode` 的结构化进度回调获取，例如校验、配音、时间轴、画面、合成、检查、完成。页面用任务 ID 查询状态，成功后提供可播放及下载的 MP4、JSON 与时间轴。失败返回阶段、原因和可用的 JSON Pointer，页面保留输入和当前草稿。原始对话与编辑中草稿在本机保存，重开窗口后可恢复。

### 9.3 AI 生成与人工确认

1. 本地解析带 `:` 或 `：` 的说话人标签，给每句分配稳定行 ID。保留标签及分隔符后的原日语正文和输入顺序。只有标签的行（如「今井：」）与下一行台词合为一句，行 ID 取台词所在行。首个说话人之前的非对话行视为课名、学习目标等标题，跳过后作为 `heading` 交给 AI 起标题，并在草稿警告中列出；对话开始后的无标签行和缺台词的标签行报出行号，避免标题被当作台词配音。实现见 `src/web/ai.ts` 的 `readDialogue`。最多三位说话人可映射到同一场的角色 ID。多于三位时提示用户划分场景，保留全局行顺序，解析不清的行提示确认。
2. AI 按行 ID 返回中文翻译、分场建议、素材建议和结构化表演建议。服务端从原始输入回填日语和标签，核对行 ID 完整且唯一。建议引用请求时提供的真实资产和能力目录，待确认建议与编辑中的剧本字段分别保存。
3. 可编辑草稿允许保存未绑定说话人、缺图和未采纳建议。用户可以更换已有道具、改用词卡或舍弃建议。出片与「导出剧本」只使用已采纳字段构建可渲染剧本，并调用共享 `prepareEpisode` 校验。可继续保存有待办的草稿，保留原文、翻译和问题定位。
4. AI 密钥和模型配置由本地服务进程读取。页面和导出的 JSON 只接收业务结果及可供用户修正的诊断。AI 返回无效内容或调用失败时，保存原始输入及既有草稿，允许重新请求。

### 9.4 运营端与权限

创作工作台和运营端共享 Node 进程的业务服务。创作端默认绑定 `127.0.0.1:4173`，运营端默认绑定 `127.0.0.1:4174`。运营使用独立页面和 `/ops/api/`。主机生成一次性初始化码，运营页面验证该码后建立管理员账号。密码经带随机盐的 scrypt 保存，恢复码随机生成并保存摘要。改密、恢复码重置和首次设置共用账号凭据更新流程，成功时替换恢复码并撤销全部旧会话。服务端校验同源请求、尝试频率和短期 HttpOnly 会话。创作端读取公共素材目录和 AI 可用标志；注册共享素材、读取运营设置、测试和保存配置均经运营鉴权。

运营端测试兼容 Chat Completions 的接口，保存前进行结构化响应检查，成功后加密落盘并更新进程内的活动配置。更换服务来源时，默认清除之前的认证密钥。服务存储目录及解密密钥由主机权限管理。远程管理员通过 SSH 本地端口转发访问回环监听，部署多人账号体系仍是独立阶段。

多服务配置以稳定 ID 保存，每套有独立的名称、供应商、模型、凭据与计费备注，活动 ID 作为任务的默认模型路由。新增服务先测试再保存，切换当前服务前复测。旧单配置转换为「原有 AI 服务」。官方预设从独立的服务商目录确定，模型查询使用同一服务凭据并禁止重定向，百炼根据工作空间和地域生成地址。Anthropic 使用原生 Messages 接口，其余服务复用兼容 Chat Completions 请求。官方目录可返回价格时直接使用，否则显示对应公开价参考或官方计价页。账户备注只用于展示。

## 10. V1.3 表演、镜头与道具

### 10.1 场内角色、剧本版本与兼容

V1.3 新剧本拟使用 `schemaVersion: 2`。每场以 `cast` 数组声明 1～3 名角色，`id` 在场内唯一且稳定，`displayName` 保存场内姓名，`assetId` 引用素材清单，`position` 取 `left`、`center` 或 `right` 且站位唯一，`voiceKey` 可覆盖角色素材的默认声音。对白的 `speaker`、可选 `addressees`、每项动作的 `actor`、递接双方和近景主体引用场内 ID。角色换位仅更新 `position`。移除角色前，可定位并重新指派仍存在的引用。中景用场内人数和站位选择版式，逐场校验背景可用构图。

共享校验入口按 `schemaVersion` 分支解析。版本 1 先用原 Schema 验证，再将 `cast.left/right` 转为场内 `left`、`right` 两个稳定 ID 和对应站位，将 `voiceOverrides` 转为角色声线，将旧说话人、近景目标和动作转为同一内部角色结构。旧自动微动缺省关闭，旧镜头、教学示意和暂停时序按原语义执行。CLI 和工作台共同使用规范化结构和原始字段路径映射，新格式导出使用版本 2。

### 10.2 道具状态与三人表演示例

`scene.props` 为本场登记道具实例，`id` 与 `assetId` 分开。同一素材可用于多个独立实例。`initialHolder` 可指定初始持有的场内角色，省略时由道具指令明确登场。`hold`、`handoff`、`stow` 指令分别建立持有、转交持有和收起状态。跨台词与镜头沿用场内同一实例的状态，换场用新场初始状态；道具特写可以显示该素材，镜头切换保持实例状态。新工作台可显式设置场景 `autoMotion`，关闭后保留显式表演。

```json
{
  "id": "visit",
  "background": "reception_room",
  "cast": [
    {"id": "li", "displayName": "李", "assetId": "ren", "position": "left", "voiceKey": "ren"},
    {"id": "tanaka", "displayName": "田中", "assetId": "aoi", "position": "center"},
    {"id": "ono", "displayName": "小野", "assetId": "mika", "position": "right"}
  ],
  "props": [{"id": "gift", "assetId": "embroidered_handkerchief", "initialHolder": "li"}],
  "beats": [
    {
      "type": "dialogue",
      "speaker": "li",
      "addressees": ["ono"],
      "ja": "小野さん、これ、どうぞ。",
      "zh": "小野，这个请收下。",
      "performance": {
        "actors": [
          {"actor": "li", "action": "reach", "start": 0.15, "end": 0.65, "prop": "gift"},
          {"actor": "ono", "action": "receive", "start": 0.35, "end": 0.8, "prop": "gift"},
          {"actor": "tanaka", "expression": "surprised", "start": 0.4, "end": 0.85}
        ],
        "props": [{"type": "handoff", "prop": "gift", "from": "li", "to": "ono", "at": 0.55}],
        "camera": [
          {"type": "group", "at": 0},
          {"type": "prop_closeup", "prop": "gift", "at": 0.82},
          {"type": "group", "at": 0.94}
        ]
      }
    }
  ]
}
```

动作支持点头、摇头、表情、静止、展示道具、伸手与接住。同一角色的互斥动作区间须分开。显式人物近景用 `actor` 指向角色，道具镜头用 `prop` 指向场内实例。示例依赖本轮补齐的角色手部素材和三人会客版式。版式须支持隔着中间站位递接，交接轨迹在中间角色的前景层可见。

素材清单可选声明闭眼帧、可动画手臂、手部挂点与道具握持锚点，坐标以素材画布为基准。换手前按角色和挂点计算轨迹，双方手臂向同一个场景坐标接合。挂点无法完全重合时，在双方动作重叠区间用连续插值从出手挂点过渡到接手挂点；换手帧只切换持有人，绘制位置继续沿同一轨迹。过渡结束后道具随接收者挂点移动。镜头投影读取同一份场内位置和持有人状态。

### 10.3 帧编译、两阶段校验与镜头优先级

1. 配音前检查字段、角色及道具引用、站位、素材能力、镜头版式、比例范围及持有人状态转移。交接双方须不同，发出方须在交接点持有道具，交接点须在两臂动作重叠区间内。缺少手部能力时标记字段路径，界面可改为独立特写。
2. 配音后，设台词首帧为 `F`、时长为 `N` 帧，相对进度 `p` 量化为 `F + floor(p × N)`。动作区间 `[start, end)` 的边界允许 `[0, 1]`，镜头和换手等瞬时 `at` 采用 `[0, 1)`。校验动作有有效帧、交接落在双方重叠区且前后各有可渲染的过渡帧、同一轨道无冲突且镜头未遮住递接关键段。比例合法但实际帧不足时，定位台词和字段并保留草稿。改长一句后从重新测得的音频编译后续全局帧。
3. 显式动作优先于旧字段，旧字段优先于自动微动。显式静止可压制自动动作。自动眨眼和待机按场景、角色与帧稳定计算，在无动作冲突且开启时填补空缺。听者仅在显式指令下点头，语音口型沿用原时间轴。
4. 显式镜头从该帧硬切，持续到同句下一镜头或台词末尾。首个显式镜头以前，可用旧 `shot` 或自动中景。同轨镜头量化到同一帧时报错。版本 2 的行内词卡或教学图叠加在画面安全区，按台词边界截断，与显式相机共存；独占画面的道具镜头在相机轨设置。行尾教学镜头是独立静音区间，结束后恢复下一事件的镜头；暂停无独立指定时回到场景中景。版本 1 延用原有的教学及暂停行为。字幕在镜头投影后独立绘制。

### 10.4 开发顺序与复验

1. 先确定场内角色引用、版本 1 转换和场内道具状态，再复用公共校验、试听、渲染入口建立工作台。导入、编辑、保存与渲染都使用相同内部模型。
2. 接入 AI 草稿和实际素材建议，验证原文保真、词卡回退和失败恢复。通过页面用完整对话跑首个真实 VOICEVOX 样片。
3. 扩展素材、Schema 和时间轴，先用固定 WAV 验证确定性、双侧动作、道具换手和旧 JSON，再接入界面编辑及 AI 表演建议。
4. 按 PRD 的 AC-15～23 从窗口复验。旧 `examples/family-gift.json` 用于兼容测试。新验收覆盖照片、递礼和手帕台词，以及三人同场、换位、跨镜头持续持有和 JSON 重开。出片后用时间轴与 ffprobe 核对画面边界和音轨，抽查交接连续帧并保留界面截图。

### 10.5 角色姿势、表演特效与入退场（表演第一期）

参考教学动画多采用「关键姿势切换加简单变换」的有限动画。第一期据此在版本 2 剧本的 `performance` 内扩展三类指令，旧剧本不受影响。

| 指令 | 字段 | 取值与行为 |
| --- | --- | --- |
| 身体动作 | `actors[].action` | 原有 `idle`、`nod`、`shake_head`、`show_prop`、`reach`、`receive`，新增 `bow`（前倾并低头）、`jump`（跳起落地）、`lean`（朝对手前倾）、`enter`（从画面外颠步入场）、`exit`（颠步出画） |
| 姿势 | `actors[].pose` | `wave`、`cheer`、`forehead`、`think`。可与动作、表情同区间叠加；同一角色的姿势区间不得重叠 |
| 特效 | `effects[]` | `{type, actor, start, end, prop?}`；`type` 取 `sweat`、`exclaim`、`question`、`sparkle`、`anger`、`heart`、`thought`。只有 `thought` 带 `prop`，取素材清单的道具 ID |

```json
"performance": {
  "actors": [
    {"actor": "imai", "pose": "forehead", "start": 0, "end": 0.62},
    {"actor": "imai", "action": "bow", "start": 0.66, "end": 1}
  ],
  "effects": [{"type": "thought", "actor": "imai", "prop": "thermometer", "start": 0.04, "end": 0.58}]
}
```

**素材**：分层角色可选声明 `poses`。每个姿势的 `body` 是 1～4 张与角色画布同尺寸的 PNG，替换身体层，多张时每 7 帧轮换（挥手、欢呼）。`front` 可选，画在脸前的手，置于头部变换组内、口型之上，随点头和鞠躬移动。手臂画在身体层时，被头部遮挡的部分自然隐藏。素材加载时逐张检查 PNG 与画布尺寸，导出时与其他图层一样复制到 Remotion 公共目录并改写路径。

**校验**（`src/script/performance.ts`）：动作、姿势、表情至少选一项且区间非空；姿势须在角色素材中声明；想法气泡须引用已有道具，其他特效不得带道具。入退场按场内台词顺序和指令起点检查：首个进出指令为 `enter` 的角色开场不在画面上，`enter` 只能用于不在场的角色，`exit` 只能用于在场角色。

**帧编译与渲染**（`src/timeline/index.ts`、`src/render/stage.tsx`、`src/render/effects.tsx`）：特效区间与动作一样按 `F + floor(p × N)` 量化为帧，帧数不足时报错。渲染时：

1. 身体动作作用于整个角色容器（`bow`、`lean` 使用两端各 25% 渐入渐出的保持曲线，`jump` 前 70% 腾空后小幅回落，`enter`、`exit` 用平滑曲线水平移动并叠加颠步）。左侧角色朝右、右侧角色朝左，中间角色朝向当前发言者。递接手臂的肩部和手部坐标随整体位移移动。
2. 姿势生效的前 5 帧对身体层做轻微挤压回弹。
3. 场景开启 `autoMotion` 且发言者无显式动作时，头部随口型帧上移（`open` 5 像素、`small` 2.5 像素）。
4. 特效锚定在头部中心（`headPivot.y` 上方 170 像素换算到屏幕），并叠加角色位移、浮动和点头位移。出现时用 7 帧回弹放大，结束前 5 帧淡出；汗滴下滑、爱心上浮、问号与感叹号在开头跳动、闪光星星旋转闪烁。特效位于前景层之上，人物近景中随镜头缩放。
5. 某帧之前最近的进出指令为 `exit` 且已结束时，该角色不再绘制；首个指令为 `enter` 时，入场前不绘制。

**界面与 AI**：「动作与镜头」页新增姿势下拉（只列出该角色素材支持的姿势）、五个身体动作和「特效」区。素材目录接口返回每个角色的 `poses`。AI 表演建议的提示词列出新动作、姿势、特效及入场约束，返回结果仍经共享校验后才可采纳。

### 10.6 扁平动物角色与办公室素材

`tools/draw_assets.py animals` 用 Pillow 10.2.0 生成羊 `mei`、狸 `tanu`、办公室 `office` 及前景 `office-desk`、道具 `thermometer` 和预览 `animal-preview.png`，不覆盖其他素材。画风为深色粗描边、扁平填色、高斯模糊腮红和奶黄色墙面，角色画布 600×820、`headPivot` 为 (300, 410)，口型层独立于表情层。姿势图层命名为 `<角色>-pose-<姿势>[-<帧>].png`，脸前的手为 `-front`。办公桌前景遮住角色下半身，人物近景时不绘制前景。默认声线：`mei` 用 `mika`，`tanu` 用 `ren`，角色档案写入 `assets/character_profiles.json`。

## 修订记录

- V1.1 增加跨集角色档案、性格和说话习惯、单集情绪与动作的字段规则及验收。
- V1.2 增加声音目录与试听、背景匹配、词汇效果、跨平台执行和 Linux 多人服务设计。
- V1.2 角色补充细化角色清单、单图渲染与 `characters` 命令，增加 AC-14。
- V1.3 新增本地页面、AI 草稿、场内角色和道具状态。[AC-15～23 验收记录](V1.3_acceptance.md)保留本次实测与未运行项。
- V1.3 表演第一期新增 10.5 姿势、特效与入退场，10.6 动物角色与办公室素材，8.3 Docker Compose 部署，9.3 支持说话人单独成行。对应 FR-17、FR-28～29 与 AC-27～28。
