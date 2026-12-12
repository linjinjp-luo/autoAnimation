# 本地部署与操作手册

这套工具从 JSON 剧本、角色素材和 VOICEVOX 配音生成 MP4。安装后在仓库根目录运行命令。跨平台部署的实测结果见 [V1.2 验收记录](V1.2_acceptance_2026-12-08.md#干净环境)。

## V1.3 浏览器工作台

安装并启动第 1 节的依赖后，在仓库根目录运行 `npm run web`。Windows PowerShell 可用 `npm.cmd run web`。终端打印 `http://127.0.0.1:4173` 后，在浏览器打开该地址。可用 `ANIMATION_PORT` 更改端口。

1. 点击「打开样例」加载小野、李和田中的会客剧本，或用「导入剧本」打开旧 JSON。需要从原文起草时，点击「粘贴示例」或粘贴自己的日语对话，然后点击「生成剧本」。每行用 `说话人：台词` 格式，也可以像课本一样把说话人单独写一行（如 `今井：`），台词写在下一行。第一个说话人之前的课名、学习目标等行会被跳过并提示；对话开始后，每行都需要有说话人。
2. 在「场景配置」更换背景、角色、站位或声线。站位与角色身份分开。更换有人占用的位置时，双方交换位置。在台词的「对白」页修改翻译或读音并试听，「教学效果」页可以调整词卡和触发时机。「动作与镜头」页可指定旁观者反应、手帕交接和道具镜头，还可添加鞠躬、跳起、前倾、入场、退场等动作，为有姿势素材的角色（羊 `mei`、狸 `tanu`）选择挥手、欢呼、扶额、托腮，并在「特效」区添加汗滴、「！」、「？」、闪光、生气符号、爱心或带图片的想法气泡。开始和结束按该句台词的百分比填写。缺少图片时可直接「改用词卡」。
3. 「保存草稿」保存在当前浏览器。经校验的剧本可「导出 JSON」。「生成视频」会显示阶段并在「成片」区域提供播放与下载。任务目录保存在 `out/workbench/`。生成失败后可以在原草稿上修改并再次提交。

### 初次设置运营管理员密码

工作台启动后，管理员打开 `http://127.0.0.1:4174/ops/`。初次访问会显示「首次设置管理员密码」。在运行工作台的主机打开 `.local/workbench-admin/setup-code.txt`，将一次性初始化码和自选密码填入页面。密码须至少 12 个字符；使用自定义数据目录时，文件路径见启动日志。设置成功后，初始化码立即失效，页面提示保存只显示一次的恢复码。以后用设置好的密码登录即可。

登录后可用「修改密码」输入当前密码并更换。忘记密码时，在登录页点「忘记密码」，用恢复码设置新密码。修改和重置均会撤销旧会话、替换旧恢复码，原 AI 配置会保留。若曾通过 `ANIMATION_ADMIN_PASSWORD` 启用旧版管理端，升级后可用原密码登录，再通过「修改密码」生成恢复码。已有账户后，环境变量不再覆盖已设置的密码。

创作者使用 `http://127.0.0.1:4173/`。管理员打开 `http://127.0.0.1:4174/ops/` 登录后，在「AI 服务」中新建一套有名称的配置。会话一小时后过期，工作台重启后需重新登录。

1. 选择 Google Gemini、OpenAI、Anthropic Claude、SpaceX/xAI Grok、DeepSeek 或通义千问。系统会填入官方接口地址。百炼需要选择与密钥匹配的北京或新加坡预设，再填工作空间 ID。也可选「自定义兼容服务」，填写完整 Chat Completions 地址。
2. 点「前往官方创建密钥」，在服务商控制台生成密钥后粘贴回运营页，再点「获取官方模型」。下拉框显示该密钥查到的模型。目录暂不可用时，可填写官方模型 ID。已保存的配置重新选中时，会使用已保存的密钥刷新目录。
3. 点「测试并保存」保存该配置，再点「设为当前服务」切换。管理员可为不同厂商、模型或账号保存多套配置。保存新的配置时，正在使用的服务继续提供请求。启用会先测试连接，失败保持旧服务。对正在使用的配置保存修改后，新配置立即生效。

模型价格标明数据来源。Grok 和百炼在接口返回计价时显示官方目录价，已逐项核对的模型附公开价参考和核对日期，其余可跳转官方计价页。账户的免费额度、折扣（例如 `0.8`）或倍率（例如 `1.1`）可单独备注，实际结算见服务商账单。管理员可以上传共享角色 PNG 并设默认声线，创作者在场景里选择已登记素材。

模型目录能列出模型，但「测试连接」仍可能收到服务商的 HTTP 429。工作台会根据服务商返回的信息区分速率或并发限制、每日额度、当前模型额度为 0 和账户余额或消费上限。收到明确的等待时间时按提示手动重试；余额、项目计费和模型额度应在服务商控制台检查。

配置保存到 `.local/workbench-admin/`，可通过 `ANIMATION_ADMIN_DATA_DIR` 指定服务账户专用目录。该目录保存账号校验数据、加密配置和解密所需的本地密钥，复制或备份时一起保护。页面只能读取 AI 密钥的配置状态。旧管理页保存的单配置会保留为「原有 AI 服务」。旧环境变量配置可作为启动预设，管理员启用已保存的服务后，由当前服务处理请求。可通过 `ANIMATION_AI_ALLOWED_ORIGINS` 限制服务地址，以英文逗号分隔完整的协议、主机与端口。

### 从远程电脑打开运营管理

工作台和运营端口都只监听服务器回环地址。已有 SSH 访问权限时，在管理员电脑运行下面的端口转发，保持该终端开启，再打开管理员电脑上的 `http://127.0.0.1:4174/ops/`。本地端口和服务器的管理端口保持一致。

```text
ssh -N -L 4174:127.0.0.1:4174 管理员账户@服务器地址
```

模型未配置时仍可打开或导入剧本、编辑、试听和渲染。配置 AI 后，「动作与镜头」也可生成待确认的表演建议。

### 用 Docker 运行（可选）

已安装 Docker Desktop（Windows 使用 WSL2 后端）或 Linux Docker 时，可不在本机安装 Node、Chrome、FFmpeg 和 VOICEVOX。在仓库根目录运行：

```text
docker compose up -d --build
docker compose ps
```

首次会拉取约 1～2 GB 的 VOICEVOX 镜像并构建工作台镜像。启动后用 `http://localhost:4173/` 打开工作台，`http://localhost:4174/ops/` 打开运营管理，须写 `localhost` 或 `127.0.0.1`。两个端口和 VOICEVOX 的 `50021` 都只映射到本机回环地址。

运营端初始化码保存在容器的数据卷中，用下面的命令查看。Git Bash 中先设置 `MSYS_NO_PATHCONV=1`，避免路径被改写。

```text
docker compose exec app cat /app/.local/workbench-admin/setup-code.txt
```

成片、运营账户与 AI 配置、配音缓存分别保存在数据卷 `autoanimation_out`、`autoanimation_admin`、`autoanimation_cache`，重启和重建镜像后保留。修改代码或素材后执行 `docker compose up -d --build`。`docker compose down` 停止服务并保留数据卷，加 `-v` 会删除这些数据。若本机已用 `npm run web` 占用 4173、4174 端口，先停止它。

## 1. 安装并启动

安装 Node.js **22.16.0**（随附 npm 10.9.2）、Chrome 或 Chromium、FFmpeg（包含 `ffprobe`）和 VOICEVOX Engine **0.26.2** CPU 版。Windows 实测使用 Chrome **157.0.8103.81** 和 FFmpeg **8.1**。安装来源和备用路径变量见 [README 环境说明](../README.md#环境)。

**Windows PowerShell**

在解压好的 VOICEVOX 引擎目录启动服务，并保持窗口开启。

```powershell
.\run.exe --host 127.0.0.1 --port 50021
```

另开 PowerShell，进入仓库根目录，将浏览器路径替换为本机的实际路径。FFmpeg 和 ffprobe 须能通过 PATH 调用，或通过 `FFMPEG_PATH` 和 `FFPROBE_PATH` 指定。

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node --version
ffmpeg -version
ffprobe -version
curl.exe --fail http://127.0.0.1:50021/version
npm.cmd ci
```

**Linux**

安装对应架构的 Node、浏览器和 FFmpeg 后，在引擎目录运行 `./run --host 127.0.0.1 --port 50021`。另开终端进入仓库根目录。

```bash
export CHROME_PATH=/usr/bin/google-chrome
node --version
ffmpeg -version
ffprobe -version
curl --fail http://127.0.0.1:50021/version
npm ci
```

若使用 Chromium，将 `CHROME_PATH` 改为实际可执行文件路径。以下命令在两平台通用。Windows 如遇 PowerShell 脚本执行限制，将 `npm` 写成 `npm.cmd`。

若低速虚拟机报 `while setting up the headless browser`，可用 `export REMOTION_BROWSER_TIMEOUT_MS=300000` 增加浏览器等待时间。PowerShell 对应写法为 `$env:REMOTION_BROWSER_TIMEOUT_MS = '300000'`。默认等待 30 秒，单位为毫秒。

VOICEVOX 也可运行在另一台可访问的主机上。在 Linux 终端用 `export VOICEVOX_URL=http://语音主机地址:50021` 配置，并用 `curl --fail "$VOICEVOX_URL/version"` 确认可用。

## 2. 跑通第一份视频

```text
npm run cli -- validate examples/family-gift.json --assets assets/manifest.json
npm run cli -- render examples/family-gift.json --assets assets/manifest.json --out out/family-gift.mp4
ffprobe -v error -show_streams -show_format -of json out/family-gift.mp4
```

`render` 会自行校验。成功后，`out/` 中会看到 MP4 和同名的 `.timeline.json`。播放 MP4 检查对白、字幕和动作。配音服务暂时无法启动时，可在 render 命令末尾加 `--voice fixture` 验证出片流程，此模式的音轨是测试音。

## 3. 选角色、换声音

先看 [四个内置角色](../assets/character-preview.png)，或在终端列出角色。剧本每场的 `cast` 例如写成 `"cast": {"left":"aoi","right":"haru"}`。台词的 `speaker` 填写 `left` 或 `right`。

```text
npm run cli -- characters
npm run cli -- voices
npm run cli -- preview-voice --voice sayo --text "こんにちは。" --out out/sayo.wav
```

内置角色还包括扁平动物风格的羊 `mei` 和狸 `tanu`，两者支持挥手、欢呼、扶额、托腮四种姿势，可配合办公室背景 `office` 使用。外观见 [动物角色预览](../assets/animal-preview.png)。这批素材可用 `python tools/draw_assets.py animals` 重建。

使用自己的图片时，把 PNG 放到 `assets/portraits/`，在 `assets/manifest.json` 的 `characters` 内增加角色条目。自备清单时，图片路径相对于该清单所在目录，且须位于其目录内。

```json
"my_actor": {"image": "portraits/my-actor.png", "voiceKey": "ren"}
```

在剧本中把想替换的一侧改为 `my_actor`，再执行校验和渲染。建议用透明背景半身图。单图可以配音、切近景和播放整图动作。若需要表情切换和声音驱动的口型，可参照内置分层角色的清单。仅换声音时，在相应场景填写 `"voiceOverrides": {"left":"sayo"}`。

## 4. 配置背景和词汇效果

把下方完整 JSON 保存为 `out/teaching-example.json`。`background` 是素材清单中的背景 ID。`locationTag` 可省略，填写时须与该背景在 `locationTags` 中声明的标签精确匹配。例如 `reception_room` 支持 `indoors`。每句对白可配置一个 `teaching` 事件。

```json
{
  "schemaVersion": 1,
  "title": "写真とハンカチ",
  "scenes": [
    {
      "id": "visit",
      "background": "reception_room",
      "locationTag": "indoors",
      "cast": {"left": "mika", "right": "ren"},
      "beats": [
        {
          "type": "dialogue",
          "speaker": "left",
          "ja": "家族の写真です。",
          "zh": "这是我家人的照片。",
          "teaching": {
            "term": "写真", "reading": "しゃしん", "zh": "照片", "pos": "noun",
            "trigger": "line_end", "durationMs": 1400,
            "effect": "prop_closeup", "prop": "family_photo"
          }
        },
        {
          "type": "dialogue",
          "speaker": "right",
          "ja": "ハンカチを渡します。",
          "zh": "我把手帕递给你。",
          "teaching": {
            "term": "渡す", "reading": "わたす", "zh": "递给", "pos": "verb",
            "trigger": "line_start", "durationMs": 1200,
            "effect": "action_demo", "prop": "embroidered_handkerchief"
          }
        },
        {
          "type": "dialogue",
          "speaker": "left",
          "ja": "大きいハンカチですね。",
          "zh": "好大一块手帕啊。",
          "teaching": {
            "term": "大きい", "reading": "おおきい", "zh": "大的", "pos": "adjective",
            "trigger": "line_start", "durationMs": 1500,
            "effect": "size_compare", "prop": "embroidered_handkerchief"
          }
        }
      ]
    }
  ]
}
```

`line_start` 与对白并行，最长显示到该句末帧。`line_end` 在句后追加静音镜头。`durationMs` 是 200～5000 的整数。照片特写、递礼和大小对比需要有效的道具 ID。只显示词卡时使用 `"effect": "card"`，可省略 `prop`。

```text
npm run cli -- validate out/teaching-example.json --assets assets/manifest.json
npm run cli -- render out/teaching-example.json --assets assets/manifest.json --out out/teaching-example.mp4
```

## 5. 常见问题

| 现象 | 检查项 |
| --- | --- |
| 退出码 2，剧本或素材无效 | 按日志中的 JSON Pointer 检查角色 ID、PNG 路径、镜头或字幕长度。 |
| 退出码 3，配音失败 | 用 `/version` 检查 VOICEVOX 是否启动，并核对 `voiceKey`。语音服务位于其他地址时，配置 `VOICEVOX_URL`。 |
| 退出码 4，渲染或导出失败 | 检查 Chrome、FFmpeg 和 ffprobe 路径。若日志说目标文件被占用，关闭播放该文件的程序后重试。 |
| 播放无声 | 先用上面的 ffprobe 命令确认 AAC 音轨，再核对播放器音量和设备输出。可播放 [样片独立 MP3](../deliverables/family-gift.mp3) 对照。 |

样片、声音试听和跨平台复跑结果见 [AC-01～13 验收记录](V1.2_acceptance_2026-12-08.md)。
