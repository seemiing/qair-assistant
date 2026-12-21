# Openstar

Màn hình waveform phát sáng + phụ đề, chạy toàn màn hình trên máy Linux không có desktop.
Bản beta 0.1: nói "Wake Up Marvin" rồi hỏi bằng giọng (mic trong trình duyệt), OpenClaw lite trả lời,
giọng Edge TTS đọc từng câu, phụ đề và waveform chạy theo. Mô tả kỹ thuật đầy đủ: [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Cài một lệnh

Xem trước, không thay đổi gì:

```bash
curl -fsSL https://raw.githubusercontent.com/seemiing/qair-assistant/main/install.sh | bash
```

Cài thật:

```bash
curl -fsSL https://raw.githubusercontent.com/seemiing/qair-assistant/main/install.sh | sudo bash -s -- --apply
```

Cần systemd và một trong `apt`, `dnf`, `pacman`, `zypper`.

Script cài cả phần "brain" (bắt buộc x86_64, cần khoảng 3 GB trống): tải một bản Node 24 riêng
và bản OpenClaw lite build sẵn từ [seemiing/openclaw-lite](https://github.com/seemiing/openclaw-lite)
(kiểm tra SHA-256 ghim trong script), rồi hỏi địa chỉ API, tên model và key. Muốn bỏ qua: `--no-brain`.
Cài không cần hỏi: `sudo OPENSTAR_BASE_URL=... OPENSTAR_MODEL=... OPENSTAR_API_KEY=... bash -s -- --apply`.
Key chỉ nằm ở `/var/lib/openstar/openclaw.json` (chmod 600), không bao giờ vào repo.
Nhập lại key/model: `sudo ./install.sh --configure`. Gỡ: `sudo /opt/openstar/uninstall.sh --apply`
(thêm `--purge-data` để xóa luôn key và bộ nhớ của brain).

Hỏi thử: `/opt/openstar/node/bin/node /opt/openstar/brain/chat.mjs "Hello"` (hoặc `npm run chat` khi phát triển).

**Đã thử:** Ubuntu 26.04 (x86_64, card AMD, loa HDMI). Debian, Fedora, Arch, openSUSE
và ARM **chưa được thử**. Chi tiết các lệnh: [deploy/README.md](deploy/README.md).

## Brain (OpenClaw lite)

`brain/brain.mjs` chạy lâu dài, nạp OpenClaw lite một lần rồi nhận câu hỏi qua HTTP `127.0.0.1:8792`
(`POST /chat`), cắt câu trả lời theo câu, tạo giọng bằng Edge TTS và đẩy cho trang kiosk qua SSE (`/events`).
Cần Node >= 24.16; khi phát triển trên máy khác, đặt `OPENSTAR_OPENCLAW_DIR` trỏ tới bản lite
và `OPENSTAR_HOME` tới thư mục cấu hình (mặc định `~/.openstar`; tạo cấu hình bằng `brain/make-config.mjs`).
Giao diện mặc định ở chế độ live; thêm `?demo` vào địa chỉ để phát lại clip M1.

## Phát triển

```bash
npm install && npm run build && npm run serve
```

Web chỉ nghe ở `127.0.0.1:8790`. Kiểm tra: `npm run typecheck`, `npm run lint`, `npm test`.
Giọng nói vào (wake word, STT) cần các file wasm/model không commit, nên chỉ có sau khi tự build.
`dist/` được commit để máy đích không phải build: **sau khi sửa code, chạy `npm run build`
và commit cả `dist/`.**

Giọng demo `public/audio/demo-voice.wav` (en-GB-RyanNeural) được sinh một lần bằng
`npm run audio:demo` (gửi các câu trong `src/script/demo-script.json` tới Microsoft Edge TTS).
