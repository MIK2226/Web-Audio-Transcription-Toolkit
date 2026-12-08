// ==UserScript==
// @name         网页音频转写助手
// @namespace    audio-transcribe-helper
// @version      0.4.0
// @description  在任意网页抓取音频，调用本地 Whisper 服务转写为文字（样品版）
// @match        *://*/*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      *
// ==/UserScript==

(() => {
    'use strict';

    if (window.top !== window.self) return;

    const DEFAULTS = {
        whisperUrl: 'http://127.0.0.1:8765/transcribe',
        language: 'auto',
        saveTxt: true
    };

    const config = {
        whisperUrl: GM_getValue('ath_whisper_url', DEFAULTS.whisperUrl),
        language: GM_getValue('ath_language', DEFAULTS.language),
        saveTxt: GM_getValue('ath_save_txt', DEFAULTS.saveTxt)
    };

    const state = {
        busy: false,
        currentMedia: null,
        mediaList: [],
        mediaStates: new WeakMap(),
        attachedMedia: new WeakSet()
    };

    const normalizeText = value => String(value || '').replace(/\s+/g, ' ').trim();

    // ====== 面板 ======
    const host = document.createElement('div');
    host.id = 'audio-transcribe-helper-host';
    host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;';
    (document.documentElement || document.body).appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });

    shadow.innerHTML = `
      <style>
        *{box-sizing:border-box;font-family:Arial,"Microsoft YaHei",sans-serif}
        .fab{width:46px;height:46px;border-radius:50%;border:0;background:#0e8a6d;color:#fff;font-size:21px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.3)}
        .panel{width:370px;background:#fff;color:#20242b;border:1px solid #d9dee8;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.2);overflow:hidden;font-size:13px;display:none}
        :host(.open) .panel{display:block}
        :host(.open) .fab{display:none}
        .head{display:flex;align-items:center;justify-content:space-between;padding:11px 13px;background:#0e8a6d;color:#fff;font-weight:700;font-size:14px}
        .head button{border:0;background:transparent;color:#fff;font-size:18px;cursor:pointer}
        .body{padding:12px}
        .status{padding:9px 10px;background:#f0f7f4;border-radius:7px;line-height:1.55;min-height:42px;word-break:break-word;margin-bottom:9px}
        .buttons{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:10px}
        button.action{border:0;border-radius:7px;padding:9px 8px;cursor:pointer;font-weight:600;background:#e6f2ee;color:#0b5c49}
        button.primary{background:#0e8a6d;color:#fff}
        button:disabled{opacity:.55;cursor:not-allowed}
        textarea{width:100%;height:130px;border:1px solid #ccd3df;border-radius:6px;padding:7px 8px;font-size:12px;resize:vertical;outline:none}
        details{border-top:1px solid #e7eaf0;padding-top:9px;margin-top:9px}
        summary{cursor:pointer;font-weight:700;margin-bottom:8px}
        label{display:block;font-size:12px;color:#4e5665;margin:8px 0 4px}
        input,select{width:100%;border:1px solid #ccd3df;border-radius:6px;padding:7px 8px;font-size:12px;outline:none;background:#fff}
        input[type=checkbox]{width:auto;margin-right:6px;vertical-align:-2px}
        .switchrow{display:flex;align-items:center;padding:8px 10px;background:#f0f7f4;border-radius:7px;margin-bottom:9px;cursor:pointer;font-size:12px;color:#20242b}
        .mediasrow{display:grid;grid-template-columns:1fr 64px;gap:7px;margin-bottom:9px}
        .save{width:100%;margin-top:9px;background:#e8f3ec!important;color:#176b38!important}
        .logs{max-height:100px;overflow:auto;background:#f8f9fb;border-radius:6px;padding:7px 8px;margin-top:8px;font-size:11px;line-height:1.5;color:#596273;white-space:pre-wrap;word-break:break-word}
        .hint{font-size:11px;color:#6b7280;line-height:1.5;margin-top:7px}
      </style>
      <button class="fab" id="fab" title="打开音频转写助手">🎧</button>
      <div class="panel">
        <div class="head">
          <span>网页音频转写助手</span>
          <button id="fold" title="收起">×</button>
        </div>
        <div class="body">
          <div class="status" id="status">就绪。请先启动本地 Whisper 服务，再点“转写当前音频”。</div>
          <label>选择要转写的音频</label>
          <div class="mediasrow">
            <select id="mediaList"><option value="auto">自动选择（正在播 / 最近播过的）</option></select>
            <button class="action" id="refreshMedia">刷新</button>
          </div>
          <div class="buttons">
            <button class="action primary" id="run">转写当前音频</button>
            <button class="action" id="health">测试 Whisper 服务</button>
          </div>
          <label class="switchrow"><input type="checkbox" id="saveTxt">转写后自动保存 txt（保存位置由服务端 config.json 决定）</label>
          <label>转写结果</label>
          <textarea id="result" placeholder="转写出的文字会显示在这里"></textarea>
          <div class="buttons" style="margin-top:7px">
            <button class="action" id="copy">复制全文</button>
            <button class="action" id="clear">清空</button>
          </div>
          <details>
            <summary>设置</summary>
            <label>识别语言</label>
            <select id="language">
              <option value="auto">自动检测</option>
              <option value="en">英语</option>
              <option value="zh">中文</option>
            </select>
            <label>本地 Whisper 地址</label>
            <input id="whisperUrl" spellcheck="false">
            <button class="action save" id="save">保存设置</button>
            <label>txt 保存目录（打开面板时自动读取当前值）</label>
            <input id="outputDir" spellcheck="false" placeholder="例如 E:/MyFiles/Documents/转写文本">
            <button class="action save" id="saveDir">保存位置到服务器</button>
            <div class="hint">默认服务地址 127.0.0.1:8765。保存位置改后立即生效，U 校园脚本也会存到新位置。目录不存在时会自动创建。</div>
          </details>
          <div class="logs" id="logs">运行日志：\n等待操作。</div>
          <div class="hint">一页多条音频时用上方下拉列表手动挑选。直链音频：直接下载转写。blob/加密流：自动播放并录音，播完转写（需要等待播放时长）。</div>
        </div>
      </div>
    `;

    const $ = selector => shadow.querySelector(selector);
    const statusEl = $('#status');
    const logsEl = $('#logs');
    const resultEl = $('#result');

    const setStatus = text => { statusEl.textContent = text; };
    const addLog = text => {
        const time = new Date().toTimeString().slice(0, 8);
        logsEl.textContent += `\n[${time}] ${text}`;
        logsEl.scrollTop = logsEl.scrollHeight;
    };
    const setBusy = busy => { $('#run').disabled = busy; };

    $('#fab').addEventListener('click', () => { host.classList.add('open'); loadServerDir(); refreshMediaList(); });
    $('#fold').addEventListener('click', () => host.classList.remove('open'));
    $('#clear').addEventListener('click', () => { resultEl.value = ''; });
    $('#copy').addEventListener('click', async () => {
        if (!resultEl.value) return;
        try {
            await navigator.clipboard.writeText(resultEl.value);
            setStatus('已复制到剪贴板。');
        } catch (_) {
            resultEl.select();
            document.execCommand('copy');
            setStatus('已复制到剪贴板。');
        }
    });

    $('#language').value = config.language;
    $('#whisperUrl').value = config.whisperUrl;
    $('#saveTxt').checked = config.saveTxt;
    $('#saveTxt').addEventListener('change', event => {
        config.saveTxt = event.target.checked;
        GM_setValue('ath_save_txt', config.saveTxt);
        setStatus(config.saveTxt ? '已开启 txt 自动保存。' : '已关闭 txt 自动保存。');
    });
    $('#save').addEventListener('click', () => {
        config.language = $('#language').value;
        config.whisperUrl = $('#whisperUrl').value.trim() || DEFAULTS.whisperUrl;
        GM_setValue('ath_language', config.language);
        GM_setValue('ath_whisper_url', config.whisperUrl);
        setStatus('设置已保存。');
    });

    const configUrl = () => config.whisperUrl.replace(/\/transcribe\/?$/, '/config');

    async function loadServerDir() {
        try {
            const response = await gmRequest({ method: 'GET', url: configUrl(), timeout: 10000 });
            const data = JSON.parse(response.responseText);
            $('#outputDir').value = data.output_dir || '';
        } catch (_) {
            $('#outputDir').placeholder = '读取失败：请确认 Whisper 服务已启动';
        }
    }

    $('#saveDir').addEventListener('click', async () => {
        const value = $('#outputDir').value.trim();
        if (!value) { setStatus('保存目录不能为空。'); return; }
        setStatus('正在把保存位置写入服务器……');
        try {
            const response = await gmRequest({
                method: 'POST',
                url: configUrl(),
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify({ output_dir: value }),
                timeout: 15000
            });
            const data = JSON.parse(response.responseText);
            $('#outputDir').value = data.output_dir;
            setStatus(`保存位置已更新：${data.output_dir}（立即生效）`);
            addLog(`txt 保存目录改为 ${data.output_dir}`);
        } catch (error) {
            setStatus(`保存位置失败：${error.message}`);
        }
    });

    // ====== 跨同源 iframe 查找 ======
    function collectDocuments() {
        const found = [];
        const seen = new Set();
        const visit = doc => {
            if (!doc || seen.has(doc)) return;
            seen.add(doc);
            found.push(doc);
            let frames = [];
            try { frames = [...doc.querySelectorAll('iframe, frame')]; } catch (_) {}
            for (const frame of frames) {
                try {
                    const child = frame.contentDocument;
                    if (child) visit(child);
                } catch (_) {}
            }
        };
        visit(document);
        return found;
    }

    function isVisible(element) {
        if (!element || !element.isConnected) return false;
        try {
            const style = element.ownerDocument.defaultView.getComputedStyle(element);
            return style.display !== 'none' && style.visibility !== 'hidden' && element.getClientRects().length > 0;
        } catch (_) {
            return false;
        }
    }

    function getMediaSignature(media) {
        return media.currentSrc || media.src || media.querySelector('source')?.src || '';
    }

    function getMediaNetworkUrl(media) {
        if (!media) return '';
        const candidates = [
            media.currentSrc,
            media.src,
            media.querySelector('source')?.src,
            media.getAttribute('src')
        ].filter(Boolean);
        return candidates.find(url => /^https?:\/\//i.test(url)) || candidates[0] || '';
    }

    function getMediaState(media) {
        let item = state.mediaStates.get(media);
        const signature = getMediaSignature(media);
        if (!item) {
            item = { signature, sourceUrl: getMediaNetworkUrl(media) || signature, recorder: null, chunks: [], recorderType: '' };
            state.mediaStates.set(media, item);
        } else if (signature && item.signature !== signature) {
            item.signature = signature;
            item.sourceUrl = getMediaNetworkUrl(media) || signature;
            item.recorder = null;
            item.chunks = [];
            item.recorderType = '';
        }
        return item;
    }

    function getMediaElements() {
        const all = [];
        for (const doc of collectDocuments()) {
            try { all.push(...doc.querySelectorAll('audio, video')); } catch (_) {}
        }
        return [...new Set(all)];
    }

    // ====== 播放器录音（blob/MSE 流的兜底方案） ======
    function startCapture(media) {
        const info = getMediaState(media);
        if (info.recorder && info.recorder.state === 'recording') return true;
        try {
            const capture = media.captureStream || media.mozCaptureStream;
            const mediaWindow = media.ownerDocument?.defaultView || window;
            const Recorder = mediaWindow.MediaRecorder || window.MediaRecorder;
            const Stream = mediaWindow.MediaStream || window.MediaStream;
            if (!capture || !Recorder || !Stream) return false;
            const stream = capture.call(media);
            const audioTracks = stream.getAudioTracks();
            if (!audioTracks.length) return false;
            const audioOnly = new Stream(audioTracks);
            const mimeCandidates = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm'];
            const mimeType = mimeCandidates.find(type => Recorder.isTypeSupported(type));
            const recorder = mimeType ? new Recorder(audioOnly, { mimeType }) : new Recorder(audioOnly);
            info.chunks = [];
            info.recorderType = recorder.mimeType || mimeType || 'audio/webm';
            recorder.addEventListener('dataavailable', event => {
                if (event.data && event.data.size > 0) info.chunks.push(event.data);
            });
            recorder.addEventListener('error', event => {
                addLog(`媒体录音出现问题：${event.error?.message || '未知错误'}`);
            });
            info.recorder = recorder;
            recorder.start(1000);
            return true;
        } catch (error) {
            addLog(`无法启动播放器录音：${error.message}`);
            return false;
        }
    }

    async function stopCaptureAndGetBlob(media) {
        const info = getMediaState(media);
        const recorder = info.recorder;
        if (!recorder) return null;
        try {
            if (recorder.state === 'recording') {
                await new Promise(resolve => {
                    recorder.addEventListener('stop', resolve, { once: true });
                    recorder.stop();
                });
            }
            const blob = new Blob(info.chunks, { type: info.recorderType || 'audio/webm' });
            info.recorder = null;
            info.chunks = [];
            return blob.size > 1000 ? blob : null;
        } catch (error) {
            addLog(`读取录音缓存失败：${error.message}`);
            info.recorder = null;
            return null;
        }
    }

    function attachMedia(media) {
        if (state.attachedMedia.has(media)) return;
        state.attachedMedia.add(media);
        getMediaState(media);
        const refresh = () => {
            const info = getMediaState(media);
            info.sourceUrl = getMediaNetworkUrl(media) || info.sourceUrl || getMediaSignature(media);
        };
        media.addEventListener('play', () => { state.currentMedia = media; refresh(); });
        media.addEventListener('loadstart', refresh);
        media.addEventListener('loadedmetadata', refresh);
    }

    function chooseCurrentMedia() {
        const list = getMediaElements();
        list.forEach(attachMedia);
        const playing = list.find(media => !media.paused && !media.ended);
        if (playing) return playing;
        if (state.currentMedia && state.currentMedia.isConnected) return state.currentMedia;
        const usable = list.filter(media => getMediaSignature(media));
        usable.sort((a, b) => Number(isVisible(b)) - Number(isVisible(a)) || b.readyState - a.readyState);
        return usable[0] || null;
    }

    // ====== 音频下拉列表 ======
    function formatDuration(seconds) {
        if (!Number.isFinite(seconds)) return '--:--';
        const m = Math.floor(seconds / 60);
        const s = Math.floor(seconds % 60);
        return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }

    function describeMedia(media, index) {
        const kind = media.tagName.toLowerCase();
        const status = !media.paused && !media.ended ? '播放中' : (media.ended ? '已播完' : '未播放');
        const url = getMediaSignature(media);
        let name = '';
        if (/^blob:/i.test(url)) name = 'blob流';
        else if (url) {
            try { name = decodeURIComponent(new URL(url, location.href).pathname.split('/').pop() || ''); }
            catch (_) { name = url.slice(0, 24); }
        }
        if (name.length > 24) name = name.slice(0, 24) + '…';
        return `#${index + 1} ${kind} ${formatDuration(media.duration)} ${status}${name ? ' · ' + name : ''}`;
    }

    function refreshMediaList() {
        const list = getMediaElements();
        list.forEach(attachMedia);
        state.mediaList = list;
        const select = $('#mediaList');
        const prev = select.value;
        select.innerHTML = '<option value="auto">自动选择（正在播 / 最近播过的）</option>';
        list.forEach((media, index) => {
            const option = document.createElement('option');
            option.value = String(index);
            option.textContent = describeMedia(media, index);
            select.appendChild(option);
        });
        select.value = prev !== 'auto' && Number(prev) < list.length ? prev : 'auto';
        addLog(`扫描到 ${list.length} 个音频/视频。`);
    }

    $('#refreshMedia').addEventListener('click', refreshMediaList);

    // ====== 网络请求 ======
    function gmRequest(options) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                timeout: options.timeout || 120000,
                ...options,
                onload: response => {
                    if (response.status >= 200 && response.status < 300) resolve(response);
                    else reject(new Error(`HTTP ${response.status}: ${response.responseText || '请求失败'}`));
                },
                onerror: () => reject(new Error('网络请求失败，请检查服务是否启动，以及 Tampermonkey 弹出的域名授权是否已允许。')),
                ontimeout: () => reject(new Error('请求超时。'))
            });
        });
    }

    function gmDownload(url) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url,
                responseType: 'blob',
                timeout: 180000,
                onload: resolve,
                onerror: response => reject(new Error(response?.error || response?.statusText || '下载被拦截')),
                ontimeout: () => reject(new Error('音频下载超时。'))
            });
        });
    }

    async function tryDirectDownload(url) {
        try {
            const response = await gmDownload(url);
            if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
            const blob = response.response;
            if (!(blob instanceof Blob) || blob.size < 1000) throw new Error(`音频为空或过小（${blob?.size || 0} 字节）`);
            addLog(`直链下载成功（${Math.round(blob.size / 1024)} KB）。`);
            return blob;
        } catch (error) {
            addLog(`直链下载失败：${error.message}`);
            return null;
        }
    }

    async function recordWhilePlaying(media) {
        if (!startCapture(media)) throw new Error('此页面不支持播放器录音（captureStream 不可用）。');
        if (media.ended) media.currentTime = 0;
        if (media.paused) {
            try {
                await media.play();
            } catch (_) {
                throw new Error('浏览器拦截了自动播放：请手动点击网页上的播放按钮，等播放结束后再点一次“转写当前音频”。');
            }
        }
        setStatus('正在边播边录，等待音频播放结束……请保持本标签页打开。');
        addLog('开始录音，等待播放结束。');
        await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('等待播放结束超时（30 分钟）。')), 30 * 60 * 1000);
            media.addEventListener('ended', () => { clearTimeout(timer); resolve(); }, { once: true });
        });
        const blob = await stopCaptureAndGetBlob(media);
        if (!blob) throw new Error('录音结果为空，可能页面播放器禁止了音轨捕获。');
        addLog(`录音完成（${Math.round(blob.size / 1024)} KB）。`);
        return blob;
    }

    // ====== 转写 ======
    async function transcribeAudio(blob) {
        const form = new FormData();
        let ext = 'webm';
        if (blob.type.includes('ogg')) ext = 'ogg';
        else if (blob.type.includes('mp4') || blob.type.includes('m4a')) ext = 'm4a';
        else if (blob.type.includes('mpeg') || blob.type.includes('mp3')) ext = 'mp3';
        else if (blob.type.includes('wav')) ext = 'wav';
        form.append('file', blob, `web-audio-${Date.now()}.${ext}`);
        form.append('language', config.language);
        form.append('save_txt', config.saveTxt ? 'true' : 'false');

        const response = await gmRequest({
            method: 'POST',
            url: config.whisperUrl,
            data: form,
            timeout: 300000
        });
        let data;
        try { data = JSON.parse(response.responseText); }
        catch (_) { throw new Error(`Whisper 返回内容无法解析：${response.responseText?.slice(0, 300)}`); }
        if (!data.success || !normalizeText(data.text)) {
            throw new Error(data.detail || 'Whisper 没有识别出有效文本。');
        }
        return data;
    }

    async function runTranscribe() {
        if (state.busy) return;
        state.busy = true;
        setBusy(true);
        try {
            const choice = $('#mediaList').value;
            let media;
            if (choice === 'auto') {
                media = chooseCurrentMedia();
            } else {
                media = state.mediaList[Number(choice)];
                if (!media || !media.isConnected) throw new Error('选中的音频已不在页面上，请点“刷新”后重新选择。');
                attachMedia(media);
            }
            if (!media) throw new Error('当前页面没有找到 audio/video 播放器。请先让页面加载出音频。');
            state.currentMedia = media;

            let blob = null;
            const url = getMediaNetworkUrl(media) || getMediaState(media).sourceUrl;
            if (url && /^https?:\/\//i.test(url)) {
                setStatus('发现音频直链，正在下载……');
                blob = await tryDirectDownload(url);
            }
            if (!blob) {
                setStatus('直链不可用，改用边播边录方式……');
                blob = await recordWhilePlaying(media);
            }

            setStatus('正在转写（本地 Whisper）……');
            const data = await transcribeAudio(blob);
            resultEl.value = normalizeText(data.text);
            setStatus(`转写完成，识别语言：${data.language}。若服务端开启保存，txt 已存入“转写文本”文件夹。`);
            addLog('转写成功。');
        } catch (error) {
            setStatus(`失败：${error.message}`);
            addLog(error.message);
        } finally {
            state.busy = false;
            setBusy(false);
        }
    }

    $('#run').addEventListener('click', runTranscribe);

    $('#health').addEventListener('click', async () => {
        setStatus('正在测试 Whisper 服务……');
        try {
            const healthUrl = config.whisperUrl.replace(/\/transcribe\/?$/, '/health');
            const response = await gmRequest({ method: 'GET', url: healthUrl, timeout: 10000 });
            const data = JSON.parse(response.responseText);
            setStatus(`服务正常：${JSON.stringify(data)}`);
        } catch (error) {
            setStatus(`服务不可用：${error.message} 请先双击“启动Whisper服务.bat”。`);
        }
    });
})();