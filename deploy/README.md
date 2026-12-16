# Kiosk Openstar trên TV

Tất cả chạy trên server, trong `~/projects/openstar`.

| Việc | Lệnh |
|---|---|
| Xem trước lệnh cài (không đổi gì) | `./deploy/install.sh` |
| Backup, cài và bật thử | `sudo ./deploy/install.sh --apply` |
| Cho tự chạy khi khởi động | `sudo ./deploy/install.sh --boot` |
| Đo độ mượt | `sudo ./deploy/measure.sh` |
| Xem trước lệnh gỡ | `./deploy/uninstall.sh` |
| Gỡ, kể cả gói đã cài thêm | `sudo ./deploy/uninstall.sh --apply --packages` |
| Tắt Openstar, bật AirPlay | `sudo systemctl start uxplay` |
| Quay lại Openstar | `sudo systemctl start openstar-kiosk` |
| Xem log | `journalctl -u openstar-kiosk -e` |

Kiosk chạy ở tty7 (`Ctrl+Alt+F1` về console), web ở `127.0.0.1:8791`.
Sau khi code đổi: `npm run build`, rồi chép `dist` vào `/opt/openstar/` (cần sudo).
