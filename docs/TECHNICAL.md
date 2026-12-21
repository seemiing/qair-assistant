# Openstar — Tài liệu kỹ thuật, milestone beta 0.1

> Trạng thái: mốc "final" trước beta release đầu tiên (2026-12-21). Mô tả đúng những gì có trong mã nguồn
> ở nhánh `main` tại thời điểm này, kể cả những giới hạn đã biết (mục 11).

## 1. Openstar là gì

Trợ lý AI kiểu Jarvis, nói chuyện bằng giọng nói. Giao diện chỉ có **waveform phát sáng phản ứng theo giọng**
và **phụ đề** đang đọc, không có khung chat. Bộ não là **OpenClaw lite** (bản OpenClaw rút gọn, chỉ giữ
agent loop, model layer, memory, skills, config; bỏ các kênh chat). Giọng đọc là Edge TTS. Người dùng gọi
bằng wake word **"Wake Up Marvin"** ngay trong trình duyệt, hỏi bằng giọng, nói chen vào được (barge-in).

Hai kiểu chạy được hỗ trợ:

| Kiểu | Dùng cho | Cách chạy |
|---|---|---|
| Kiosk Linux (systemd, không desktop) | Máy ở nhà/phòng lab nối TV, loa | `install.sh` (mục 8) |
| Máy phát triển macOS | Dev, thử mic thật | `scripts/mac/start.sh` (mục 9) |

## 2. Kiến trúc tổng thể

```
 Trình duyệt (kiosk Chromium hoặc tab thường)                         Máy chạy (Node 24)
┌──────────────────────────────────────────────┐        ┌──────────────────────────────────────┐
│ Mic ─ VAD (Silero) ─ Whisper STT ─ wake word │        │ static-server  :8791 (UI + proxy)    │
│        │ (Web Worker, WebGPU/WASM)           │        │    │ /events /audio /chat /wake /poll│
│        ▼ văn bản                             │ HTTP   │    ▼                                 │
│ controller.ts (máy trạng thái)  ───────────────────────► brain.mjs  127.0.0.1:8792           │
│ waveform (Canvas) + phụ đề (teleprompter)    │ ◄─SSE──│   ├─ OpenClaw lite (agent, tools)    │
│ Web Audio phát MP3 từng câu                  │        │   ├─ RAG (SQLite FTS5, role = khách) │
└──────────────────────────────────────────────┘        │   ├─ Edge TTS (MP3 từng câu)         │
                                                        │   └─ fast-llm (Ollama, lời chào wake)│
                                                        └──────────────┬───────────────────────┘
                                                                       ▼ OpenAI-compatible
                                                        9router / Ollama / OpenRouter (cấu hình)
```

Nguyên tắc thiết kế:
- **Cloud trước, máy yếu**: TTS và model gọi dịch vụ ngoài; chỉ STT/VAD chạy cục bộ trong trình duyệt.
- **Mọi thứ nghe loopback**: brain luôn `127.0.0.1:8792`; chỉ page server mới có thể mở thêm đúng một địa chỉ (mục 7).
- **Một tiến trình brain dài hạn**: nạp OpenClaw lite một lần (lượt đầu ~16 s, lượt sau 1,4–3,7 s), không spawn process mới mỗi câu.
- **Không bí mật trong repo**: khoá API chỉ ở file cấu hình quyền 600 ngoài repo.

## 3. Cấu trúc thư mục

| Đường dẫn | Vai trò |
|---|---|
| `src/` | Web UI (TypeScript, Vite): `render/` waveform, `ui/` phụ đề + debug panel + khung gõ, `audio/` phát giọng live, `voice/` mic/VAD/STT/wake/controller, `script/` clip demo M1 |
| `brain/` | Brain Node: `brain.mjs` (HTTP + SSE), `speech.mjs` (cắt câu + Edge TTS), `rag-context.mjs`, `fast-llm.mjs`, `session-command.mjs`, `chat.mjs` (CLI), `make-config.mjs` |
| `server/static-server.mjs` | Page server: phục vụ `dist/`, proxy tới brain, cổng mật khẩu, relay long-poll |
| `server/rag/` | `schema.sql`, `access.mjs` (lớp truy cập duy nhất, phân quyền), `seed.mjs` (dữ liệu giả) |
| `deploy/` | systemd units (`openstar-brain`, `openstar-ui`, `openstar-kiosk`), `kiosk-start.sh`, gỡ cài, đo FPS |
| `scripts/mac/` | `start.sh`, `stop.sh`, `uninstall.sh` cho máy dev macOS |
| `install.sh` | Trình cài một lệnh cho systemd Linux |
| `tests/` | 10 file test, 59 test (vitest) |
| `docs/` | Tài liệu này và ảnh mockup |

## 4. Brain (`brain/brain.mjs`)

HTTP trên `127.0.0.1:8792`:

| Endpoint | Chức năng |
|---|---|
| `GET /events` | SSE: `reply` (hiện câu đầu ngay), `sentence` (kèm URL MP3), `log` (cho debug panel) |
| `GET /audio/<id>.mp3` | MP3 từng câu, giữ trong RAM 10 phút |
| `POST /chat` `{message, silent?}` | Hỏi agent; trả `{text, ms}` và đẩy giọng qua SSE |
| `POST /wake` | Wake word đã nghe: trả lời chào ngắn (xem 4.2), không qua agent |
| `GET /healthz` | `{ready}` sau khi chạy xong lượt khởi động |

### 4.1 Luồng một câu hỏi
1. `/chat` → nếu cả câu là lệnh phiên mới ("new session", "start over", "reset conversation", "reset"…) thì đổi sang session id mới `openstar-main-<thời gian>` (transcript cũ giữ nguyên trên đĩa) và đọc "Okay, starting a fresh conversation."
2. Tra RAG với **vai trò khách** (mục 6), nhét đoạn trích vào `extraSystemPrompt`.
3. Gọi `agentCommandFromIngress` của OpenClaw lite (hàng đợi tuần tự, `thinking: off`, `deliver: false`).
4. Cắt câu, phát `reply` ngay (hiện phụ đề câu đầu), tổng hợp **song song** Edge TTS từng câu, giữ giọng đến khi 3 câu đầu xong (`OPENSTAR_PREBUFFER`) rồi phát `sentence` theo thứ tự.
5. Phụ đề live chỉ dùng một style `normal` (đã bỏ cảm xúc emph/alert; UI vẫn hỗ trợ cho clip `?demo`).

### 4.2 Đường nhanh cho wake word (`fast-llm.mjs`)
Wake word không qua agent. Brain giữ sẵn **4 lời chào** (văn bản + MP3) do Ollama `qwen3.5:4b` sinh trước, nên "Wake up Marvin" được đáp gần như tức thì; hết hàng đợi hoặc Ollama không chạy thì dùng câu cố định ("Yes?", "Go ahead."…). Model này cũng được giữ nóng bằng `keep_alive`.

### 4.3 Cấu hình model
`brain/make-config.mjs` ghi `openclaw.json` (quyền 600) với một provider OpenAI-compatible (mặc định `9router`), model, workspace; `gateway` chỉ loopback, mDNS tắt, không tự cập nhật; deny 5 tool không dùng (`progress_card`, `openclaw`, `session_project`, `github_search`, `github_read`) để prompt ngắn hơn. Giá trị lấy từ biến môi trường (`OPENSTAR_API_KEY`, `OPENSTAR_BASE_URL`, `OPENSTAR_MODEL`, `OPENSTAR_PROVIDER`) để khoá không hiện trong danh sách tiến trình.

## 5. Giọng nói trong trình duyệt (`src/voice/`)

```
getUserMedia (echoCancellation + noiseSuppression)
  → high-pass 120 Hz, gain 0,7 → AnalyserNode (mức mic liên tục cho biểu tượng nghe)
  → AudioWorklet 16 kHz → VAD Silero (vad-web) → FrameBuffer
  → Whisper (Web Worker) → wake.ts (khớp mờ) → controller.ts → POST /chat
```

- **Máy trạng thái** (`controller.ts`): `asleep` →(wake)→ `awake` (chờ câu hỏi `ARMED_MS` = 8 s) → hỏi → brain trả lời → cửa sổ hỏi tiếp 12 s không cần wake.
- **Wake word** (`wake.ts`): Whisper chép chữ rồi khớp mờ cụm 2–4 từ với "wakeupmarvin" (sai tối đa 2 ký tự, từ cuối khớp "marvin" sai tối đa 2); lọc ảo giác Whisper ("thank you", "you"…). Quyết định giữ hướng Whisper + khớp mờ thay vì train openWakeWord/Porcupine.
- **STT**: mặc định `whisper-tiny.en` (nhanh, ít chính xác); `?stt=turbo` dùng `whisper-large-v3-turbo` q4f16 trên WebGPU (~565 MB tải lần đầu, ~0,9 s/lượt, ép tiếng Anh); không có WebGPU thì tự về tiny. Có hiển thị chữ live khi đang nói (chép lại mỗi 500 ms).
- **Barge-in**: mic phải vượt ngưỡng `0.6` liên tục `300 ms` ở ≥60% mẫu thì mới cắt giọng; tiếng loa dội lại và tiếng ồn nhỏ hơn nên không tự ngắt.
- **Tinh chỉnh bằng URL** (không cần build): `?voice=off` tắt giọng vào (mặc định bật), `?gain=`, `?hp=`, `?ns=0`, `?vadpos=`, `?vadneg=`, `?barge=`, `?live=`, `?stt=turbo`, `?debug=0|1`, `?demo` (clip M1), `?capture=<tag>` (chẩn đoán: lưu wav 16 kHz + chữ vào `~/.openstar/captures`).
- Tài nguyên VAD/ONNX Runtime wasm được `scripts/copy-voice-assets.mjs` chép vào `public/voice-assets` (gitignore) lúc `dev`/`build`, trang tải từ chính origin của nó, không qua CDN.
- Mic chỉ chạy ở secure context (`https` hoặc `localhost`).

## 6. Cơ sở tri thức RAG (`server/rag/`)

SQLite một file (`node:sqlite`, FTS5 không phân biệt dấu), `data/rag.db` **không nằm trong repo** (gitignore). Tạo/nạp lại bằng `server/rag/seed.mjs` (`--reset`; dữ liệu mẫu là **giả**, `is_dummy = 1`: 5 dự án lab, mỗi dự án một tài liệu công khai và một tài liệu nội bộ theo nhóm).

- Vai trò: **0 khách, 1 sinh viên, 3 admin** + nhóm/dự án. Tài liệu `public` hoặc `internal` (có hoặc không `group_id`).
- **Lọc quyền ngay trong SQL trước khi dữ liệu tới AI**; mọi truy cập qua `createRag(db)` (`access.mjs`) và có `audit_log`. Danh tính lấy từ kết nối, không từ body hay lời model.
- Brain hiện **luôn là khách (role 0)**: tài liệu nội bộ không bao giờ vào prompt. Đăng nhập sinh viên/admin chưa làm.
- Truy vấn nối các từ liền kề để tên bị tách bởi nhận dạng giọng nói ("Soil Net") vẫn khớp "SoilNet".
- Không có DB thì brain vẫn chạy, chỉ không có tri thức lab.

## 7. Page server và truy cập từ xa (`server/static-server.mjs`)

Phục vụ `dist/` ở `127.0.0.1:8791` và chuyển tiếp tới brain: `GET /events`, `GET /audio/*.mp3` (luôn); `POST /chat`, `POST /wake` (chỉ khi `OPENSTAR_CHAT=1`; chỉ truyền trường `message`, brain luôn xử lý như khách; chỉ nhận request cùng origin).

Truy cập từ máy khác (tuỳ chọn, tắt mặc định):
- `OPENSTAR_HOST` = đúng **một** địa chỉ (cấm `0.0.0.0`/`::`).
- `OPENSTAR_PUBLIC_HOST` + `OPENSTAR_PASSWORD_FILE`: nghe thêm một địa chỉ, **bắt buộc mật khẩu** HTTP Basic (≥12 ký tự, so sánh thời gian hằng, 10 lần sai từ một IP khoá 15 phút). Kết nối loopback miễn mật khẩu.
- `GET /poll?after=<id>`: relay long-poll cho `/events` vì Cloudflare quick tunnel không chuyển server-sent events.
- `POST /capture`: công cụ chẩn đoán, cùng origin, tối đa 2 MB.
- Brain và 9router không bao giờ nghe ngoài loopback.

## 8. Cài đặt kiosk Linux (`install.sh`)

`curl -fsSL …/install.sh | bash` chỉ **xem trước**; thêm `sudo … -s -- --apply` mới cài. Yêu cầu systemd + apt/dnf/pacman/zypper; phần brain cần x86_64 và ~3 GB. Script: backup trước khi đổi, tạo user `openstar`, cài `cage` + Chromium kiosk (tty7), tải **Node 24.21.0** riêng và **OpenClaw lite** từ Release `openstar-lite-v1` của `seemiing/openclaw-lite` (SHA-256 ghim trong script, sai thì dừng), hỏi base URL/model/key rồi ghi `/var/lib/openstar/openclaw.json` (600). Dịch vụ: `openstar-brain` (MemoryMax 3G, `ProtectSystem=strict`), `openstar-ui`, `openstar-kiosk`; `--boot` cho tự chạy khi khởi động; `--update`, `--configure`; gỡ bằng `/opt/openstar/uninstall.sh --apply [--purge-data]`. Chi tiết: `deploy/README.md`. **Đã thử:** Ubuntu 26.04 x86_64 (card AMD, loa HDMI); các distro khác và ARM chưa thử.

**Giọng nói vào trên kiosk:** `dist/` commit trong repo **không** kèm `dist/voice-assets` và các file `.wasm` (hơn 80 MB), nên bản cài bằng `install.sh` chỉ có giao diện, phụ đề và giọng đọc; wake word/STT cần tự `npm install && npm run build` rồi chạy (hoặc `sudo ./install.sh --update` từ thư mục đã build).

## 9. Máy phát triển macOS

`scripts/mac/start.sh` khởi động 9router (cổng 20128), brain, page server (`:8791`); log/pid ở `~/.openstar/run`; `stop.sh`, `uninstall.sh` đi kèm. `OPENSTAR_LLM=ollama` đổi sang Ollama cục bộ. OpenClaw lite lấy từ `../openclaw-lite` hoặc `OPENSTAR_OPENCLAW_DIR`. Nếu có `~/.openstar/ui-password` thì UI nghe thêm IP LAN và đòi mật khẩu.

Phát triển: `npm install`, `npm run dev` (Vite, proxy tới brain), `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.

## 10. OpenClaw lite

Repo `seemiing/openclaw-lite` (nhánh `openstar-trim`, dựa trên OpenClaw v2026.12.10, MIT, **không chính thức**). Bản dùng cho beta là Release **`openstar-lite-v1`** (`298c9dce936`, `openclaw-lite-linux-x64.tar.gz`, SHA-256 `9b949db3…0121575`, cần Node ≥ 24.16). Giữ: agent loop, công cụ lõi (code, chạy lệnh, web search…), skills, memory, provider qua 9router. Đã gỡ: kênh chat, Codex/Copilot, dashboard, worker từ xa, LanceDB, plugin giọng nói của hãng khác, phần lớn provider ảnh/giọng/tìm kiếm. Brain nạp nó trong cùng process (`dist/plugin-sdk/agent-runtime.js`), cấu hình và state riêng (`OPENSTAR_HOME`, mặc định `~/.openstar`), **không đụng** cấu hình OpenClaw đang chạy của người dùng (`~/.openclaw`).

## 11. Giới hạn đã biết (beta)

- `install.sh` từ GitHub chưa kèm tài nguyên giọng nói vào (mục 8).
- Chưa test cài thật bằng `install.sh` bản mới trên máy sạch; chưa kiểm chứng 9router tự chạy sau reboot.
- 472 file unit test của OpenClaw lite không chạy được ở bản rút gọn (chức năng đã kiểm tay); lệnh `doctor` không dùng được; còn lỗi chưa rõ nguyên nhân ở node-host và LLM idle watchdog. Test của Openstar (59) đều đạt.
- Chỉ tiếng Anh; tiếng Việt chưa làm. Độ chính xác STT (tiny.en) còn thấp với giọng thật; chưa đo AEC/nhận nhầm wake word trên mic thật.
- Chưa có đăng nhập sinh viên/admin (RAG chỉ khách), chưa đặt lịch qua chat, chưa embedding, chưa chặn agent đọc thẳng `rag.db` (agent có công cụ chạy lệnh — không đưa dữ liệu nhạy cảm vào DB khi chưa xử lý).
- Debug panel (nhật ký OpenClaw) **bật mặc định mọi nơi** (`?debug=0` để ẩn); nên tắt cho bản dùng thật.
- Ollama cục bộ mới thử với `qwen3.5:4b` (context hiệu dụng nhỏ); web search chưa cấu hình.
- Mã `.mjs` của brain/RAG chưa gõ kiểu JSDoc (`@ts-nocheck`).

## 12. Quản lý phát hành

- Repo: `seemiing/qair-assistant` (công khai), một nhánh `main` duy nhất; tác giả commit `seemiing`.
- Phiên bản ghi nhận ở thời điểm này: Openstar `0.1.0` (beta), OpenClaw lite `openstar-lite-v1`.
- Không bao giờ commit: khoá API, `~/.openstar`, `~/.9router`, `ui-password`, `data/rag.db`, `.env`. Đã quét secret trước khi đẩy lên (mục "Quét secret" trong PROGRESS.md).
