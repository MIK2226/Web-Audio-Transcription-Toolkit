from fastapi import FastAPI, UploadFile, File, Form, Body, HTTPException
from faster_whisper import WhisperModel
from zhconv import convert as zh_convert
import tempfile
import os
import json
from datetime import datetime

app = FastAPI(title="U Campus Helper Whisper Service")

SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.path.join(SERVER_DIR, "config.json")
# 面板改动只写 config.local.json（gitignore），config.json 保持仓库默认值，避免个人路径被提交
LOCAL_CONFIG_PATH = os.path.join(SERVER_DIR, "config.local.json")

def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}

def load_config():
    merged = read_json(CONFIG_PATH)
    merged.update(read_json(LOCAL_CONFIG_PATH))
    return merged

config = load_config()

def default_output_dir():
    value = config.get("output_dir") or "transcripts"
    return value if os.path.isabs(value) else os.path.join(SERVER_DIR, value)

print("正在加载 Whisper 模型，请稍候……")
# base.en 仅支持英语；需要中文等多语言时在 config.json 把 model 改为 "base"
MODEL_NAME = config.get("model") or "base.en"
model = WhisperModel(MODEL_NAME, device="cpu", compute_type="int8")
print("Whisper 模型加载成功！")

@app.get("/health")
def health():
    return {"status": "ok", "model": MODEL_NAME}

@app.get("/config")
def get_config():
    return {"save_txt": bool(config.get("save_txt")), "output_dir": default_output_dir(), "model": MODEL_NAME}

@app.post("/config")
def update_config(payload: dict = Body(...)):
    if "output_dir" in payload:
        value = str(payload["output_dir"] or "").strip()
        if not value:
            raise HTTPException(status_code=400, detail="保存目录不能为空")
        try:
            os.makedirs(value, exist_ok=True)
        except OSError as exc:
            raise HTTPException(status_code=400, detail=f"目录无法创建：{exc}")
        config["output_dir"] = value
    if "save_txt" in payload:
        config["save_txt"] = bool(payload["save_txt"])
    local = read_json(LOCAL_CONFIG_PATH)
    for key in ("output_dir", "save_txt"):
        if key in payload:
            local[key] = config[key]
    try:
        with open(LOCAL_CONFIG_PATH, "w", encoding="utf-8") as f:
            json.dump(local, f, ensure_ascii=False, indent=2)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"config.local.json 写入失败：{exc}")
    return {"success": True, "save_txt": bool(config.get("save_txt")), "output_dir": default_output_dir()}

@app.post("/transcribe")
async def transcribe(file: UploadFile = File(...), language: str = Form("auto"), save_txt: str = Form(None)):
    temp_path = None
    try:
        suffix = os.path.splitext(file.filename or "audio.mp3")[1] or ".mp3"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:
            temp_path = temp.name
            temp.write(await file.read())

        print("收到音频，正在转写……")
        segments, info = model.transcribe(
            temp_path,
            language=None if language == "auto" else language,
            beam_size=5,
            vad_filter=True
        )
        segments = list(segments)
        # Whisper 中文输出常为繁体，统一转简体
        is_zh = info.language == "zh"
        clean = lambda value: zh_convert(value, "zh-cn") if is_zh else value
        text = " ".join(clean(segment.text.strip()) for segment in segments).strip()
        print("转写完成！")

        should_save = config.get("save_txt") if save_txt is None else save_txt == "true"
        if should_save:
            try:
                out_dir = default_output_dir()
                os.makedirs(out_dir, exist_ok=True)
                txt_path = os.path.join(out_dir, datetime.now().strftime("%Y-%m-%d_%H-%M-%S.txt"))
                with open(txt_path, "w", encoding="utf-8") as f:
                    f.write(text)
                print("已保存转写文本：", txt_path)
            except OSError as exc:
                print("保存 txt 失败（不影响转写结果）：", exc)

        return {
            "success": True,
            "language": info.language,
            "text": text,
            "segments": [
                {
                    "start": round(segment.start, 2),
                    "end": round(segment.end, 2),
                    "text": clean(segment.text.strip())
                }
                for segment in segments
            ]
        }
    except Exception as exc:
        print("转写出错：", str(exc))
        raise HTTPException(status_code=500, detail=str(exc))
    finally:
        if temp_path and os.path.exists(temp_path):
            os.remove(temp_path)
