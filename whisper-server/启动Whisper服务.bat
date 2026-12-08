@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==========================================
echo U Campus Helper - Local Whisper Service
echo ==========================================
echo.
python --version
if errorlevel 1 (
  echo [错误] 未检测到 Python。请先安装 Python 3.10 或 3.11，或使用 Anaconda Prompt。
  pause
  exit /b 1
)
echo.
echo 正在检查并安装依赖……
python -m pip install -r requirements.txt
if errorlevel 1 (
  echo [错误] 依赖安装失败，请检查网络和 Python 环境。
  pause
  exit /b 1
)
echo.
echo 正在启动 Whisper 服务。首次运行会下载模型，请耐心等待。
echo 服务地址：http://127.0.0.1:8765
echo 健康检查：http://127.0.0.1:8765/health
echo 关闭此窗口即可停止服务。
echo.
rem 使用国内镜像下载模型，避免 huggingface.co 连接失败
set HF_ENDPOINT=https://hf-mirror.com
python -m uvicorn whisper_server:app --host 127.0.0.1 --port 8765
pause
