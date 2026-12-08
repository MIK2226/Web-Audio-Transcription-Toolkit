# 网页音频转写工具包

把任意网页里的音频变成文字。浏览器脚本负责抓取音频，本地 Whisper 服务负责语音识别，全程音频不出本机。

## 组成

```
网页音频转写工具包/
├── whisper-server/
│   ├── whisper_server.py        # 本地转写服务（FastAPI + faster-whisper）
│   ├── requirements.txt         # Python 依赖清单
│   ├── config.json              # 服务端配置（保存开关/目录/模型）
│   └── 启动Whisper服务.bat       # Windows 一键启动（含国内镜像配置）
├── userscript/
│   └── AudioTranscribe.user.js  # 油猴脚本 v0.4.0，任意网页生效
└── 安装说明.txt                  # 迁移安装速查
```

## 功能

| 功能 | 说明 |
|---|---|
| 网页音频抓取 | 自动扫描页面（含同源 iframe）的 audio/video；直链直接下载，blob/加密流边播边录兜底 |
| 多音频选择 | 面板下拉列表列出全部音频（序号/时长/状态/文件名），可手动挑选；默认自动选正在播放的 |
| 本地转写 | faster-whisper 多语言模型（base），CPU 运行，无需显卡，音频不上传 |
| 中英文支持 | 自动检测语言，也可手选；中文输出自动转简体 |
| txt 自动保存 | 面板开关即点即生效；保存目录可在面板查看和修改，同步写入服务端配置 |
| 结果面板 | 转写文本一键复制，运行日志可查 |

## 环境要求

- Windows + Chrome + [Tampermonkey](https://www.tampermonkey.net/) 扩展
- Python 3.10+（64 位，安装时勾选 Add to PATH）
- 首次启动需联网下载模型（约 145MB，已配置国内镜像 hf-mirror.com）

## 快速开始

1. 把 `userscript/AudioTranscribe.user.js` 拖进 Chrome 窗口，点"安装"。
2. 按需修改 `whisper-server/config.json` 的 `output_dir`（txt 保存目录）。
3. 双击 `启动Whisper服务.bat`，等待"Whisper 模型加载成功"，保持窗口开启。
4. 浏览器访问 `http://127.0.0.1:8765/health`，返回 `{"status":"ok","model":"base"}` 即就绪。
5. 打开任意有音频的网页 → 右下角绿色 🎧 按钮 → "转写当前音频"。

## 配置说明

面板上可改（即点即生效）：

- **txt 保存开关**：勾选状态自动记住
- **txt 保存目录**：打开面板自动读取当前值，修改后点"保存位置到服务器"，立即生效
- **识别语言**：自动检测 / 英语 / 中文
- **Whisper 服务地址**：默认 `http://127.0.0.1:8765/transcribe`

服务端 `config.json`（仓库默认值，一般不用手改）。面板改动会写入同目录的 `config.local.json`（已被 git 忽略，不会随仓库提交），启动时自动覆盖默认值：

| 字段 | 默认值 | 说明 |
|---|---|---|
| `save_txt` | `true` | 未收到脚本开关参数时是否保存 txt |
| `output_dir` | `transcripts`（服务目录下） | txt 保存目录，不存在会自动创建；相对路径按服务所在目录解析 |
| `model` | `base` | 多语言模型；改回 `base.en` 则仅英语（改模型需重启服务） |

## 服务接口

| 接口 | 用途 |
|---|---|
| `GET /health` | 健康检查 |
| `POST /transcribe` | 转写音频（multipart：`file`，可选 `language`、`save_txt`） |
| `GET /config` | 读取服务端配置 |
| `POST /config` | 修改保存目录/开关（JSON） |
| `GET /docs` | 自带的接口测试页，可手动上传音频文件转写 |

## 常见问题

**启动报端口占用（10048）？**
已有一个服务在跑。关掉旧的终端窗口再启动。

**模型下载失败或留下 0 字节文件？**
直连 huggingface.co 在国内不稳定。确认 bat 中 `HF_ENDPOINT=https://hf-mirror.com` 存在；或从旧电脑拷贝 `C:\Users\<用户名>\.cache\huggingface\hub` 到新电脑相同位置。

**点了转写提示自动播放被拦截？**
blob/加密流需要边播边录。手动点网页播放器的播放按钮，播完后再点一次"转写当前音频"。

**转写要等很久？**
直链音频几秒出结果；边播边录方式必须等音频完整播完，属正常现象。转写本身速度取决于 CPU。

**Tampermonkey 弹窗问域名授权？**
首次下载某网站音频时出现，点"总是允许"。

**页面有代理软件时连不上服务？**
确认代理规则放行 `127.0.0.1` / `localhost`。

## 隐私与安全

- 音频由本机 Whisper 服务处理，不上传任何服务器；本工具包不含任何云端 AI 调用。
- 服务仅绑定 `127.0.0.1`，请勿改为 `0.0.0.0` 或暴露到公网。
- 转写文本可能包含课程内容，分享 txt 前注意是否涉及他人版权或个人信息。
- 请遵守所在学校、课程平台及相关服务的使用规定，自行判断转写结果的准确性。

## 许可证

[MIT License](LICENSE)