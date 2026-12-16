# Openstar (M1)

Màn hình waveform + phụ đề, phát một đoạn voice cố định. Kế hoạch: PLANS/phase1.md.

    npm install
    npm run build
    npm run serve      # http://127.0.0.1:8790 (chỉ nghe trên localhost)

Kiểm tra: `npm run typecheck`, `npm run lint`, `npm test`.

Giọng demo `public/audio/demo-voice.wav` (en-GB-RyanNeural) được sinh một lần bằng
`npm run audio:demo` (gửi các câu trong `src/script/demo-script.json` tới Microsoft Edge TTS)
và cập nhật luôn thời điểm từng câu.
