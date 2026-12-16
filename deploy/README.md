# Kiosk Openstar

| Việc | Lệnh |
|---|---|
| Xem trước (không đổi gì) | `./install.sh` |
| Backup, cài và bật thử | `sudo ./install.sh --apply` |
| Máy có AirPlay (uxplay) dùng chung màn hình | thêm `--conflicts=uxplay.service` |
| Cho tự chạy khi khởi động | `sudo ./install.sh --boot` |
| Cập nhật bản build mới | `sudo ./install.sh --update` |
| Đo độ mượt | `sudo ./deploy/measure.sh` |
| Gỡ (xem trước) | `./deploy/uninstall.sh` |
| Gỡ, kể cả gói đã cài thêm | `sudo ./deploy/uninstall.sh --apply --packages` |
| Xem log | `journalctl -u openstar-kiosk -e` |

Kiosk chạy ở tty7 (`Ctrl+Alt+F1` về console). Cổng, loa và card màn hình chỉnh trong
`/etc/openstar.conf`. Backup nằm ở `/var/backups/openstar/`.
