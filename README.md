# Openstar

Màn hình waveform phát sáng + phụ đề, chạy toàn màn hình trên máy Linux không có desktop.
Giai đoạn hiện tại (M1) phát một đoạn giọng cố định.

## Cài một lệnh

Xem trước, không thay đổi gì:

```bash
curl -fsSL https://raw.githubusercontent.com/__OWNER__/qair-assistant/main/install.sh | bash
```

Cài thật:

```bash
curl -fsSL https://raw.githubusercontent.com/__OWNER__/qair-assistant/main/install.sh | sudo bash -s -- --apply
```

Cần systemd và một trong `apt`, `dnf`, `pacman`, `zypper`.

**Đã thử:** Ubuntu 26.04 (x86_64, card AMD, loa HDMI). Debian, Fedora, Arch, openSUSE
và ARM **chưa được thử**. Chi tiết các lệnh: [deploy/README.md](deploy/README.md).

## Phát triển

```bash
npm install && npm run build && npm run serve
```

Web chỉ nghe ở `127.0.0.1:8790`. Kiểm tra: `npm run typecheck`, `npm run lint`, `npm test`.
`dist/` được commit để máy đích không phải build: **sau khi sửa code, chạy `npm run build`
và commit cả `dist/`.**

Giọng demo `public/audio/demo-voice.wav` (en-GB-RyanNeural) được sinh một lần bằng
`npm run audio:demo` (gửi các câu trong `src/script/demo-script.json` tới Microsoft Edge TTS).
