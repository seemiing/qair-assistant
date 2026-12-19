// @ts-nocheck - plain JS module, not yet typed with JSDoc (see PROGRESS.md)
// Nạp DỮ LIỆU GIẢ cho RAG. Mọi bản ghi is_dummy = 1 và có chữ "[DỮ LIỆU GIẢ]".
// Dùng: node server/rag/seed.mjs [--reset]   (--reset chỉ xoá các bản ghi is_dummy = 1 rồi nạp lại)
import { openDb, createRag, DEFAULT_DB } from './access.mjs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const TAG = '[DỮ LIỆU GIẢ]';
mkdirSync(dirname(DEFAULT_DB), { recursive: true });
const db = openDb();
const rag = createRag(db);

if (process.argv.includes('--reset')) {
  db.exec(`
    DELETE FROM chunks_fts WHERE rowid IN (SELECT c.id FROM chunks c JOIN documents d ON d.id = c.document_id WHERE d.is_dummy = 1);
    DELETE FROM documents WHERE is_dummy = 1;
    DELETE FROM bookings WHERE is_dummy = 1; DELETE FROM soil_readings WHERE is_dummy = 1;
    DELETE FROM robots WHERE is_dummy = 1; DELETE FROM work_schedule WHERE is_dummy = 1;
    DELETE FROM devices WHERE is_dummy = 1;
    DELETE FROM user_groups WHERE user_id IN (SELECT id FROM users WHERE is_dummy = 1);
    DELETE FROM users WHERE is_dummy = 1; DELETE FROM groups WHERE is_dummy = 1;`);
} else if (db.prepare('SELECT COUNT(*) n FROM documents').get().n > 0) {
  console.error('DB đã có dữ liệu. Dùng --reset để nạp lại dữ liệu giả (chỉ xoá bản ghi giả).');
  process.exit(1);
}

const run = (sql, ...a) => db.prepare(sql).run(...a);

// --- Nhóm & người dùng ---
const groups = [
  ['g-robot', 'Nhóm Robot nông nghiệp', 'Robot tự hành đi trên luống cây'],
  ['g-soil', 'Nhóm Cảm biến đất', 'Mạng cảm biến độ ẩm, dinh dưỡng đất'],
  ['g-edge', 'Nhóm AI trên thiết bị biên', 'Chạy mô hình AI trên Jetson và Raspberry Pi'],
];
for (const [id, name, d] of groups)
  run(
    'INSERT INTO groups (id,name,description,is_dummy) VALUES (?,?,?,1)',
    id,
    `${name} ${TAG}`,
    d,
  );
const users = [
  ['u-admin', 'Admin Giả', 3, []],
  ['u-an', 'Sinh viên An', 1, ['g-robot']],
  ['u-binh', 'Sinh viên Bình', 1, ['g-soil']],
  ['u-chi', 'Sinh viên Chi', 1, ['g-edge', 'g-soil']],
  ['u-dung', 'Sinh viên Dũng (chưa vào nhóm)', 1, []],
];
for (const [id, name, role, gs] of users) {
  run('INSERT INTO users (id,name,role,is_dummy) VALUES (?,?,?,1)', id, `${name} ${TAG}`, role);
  for (const g of gs) run('INSERT INTO user_groups (user_id,group_id) VALUES (?,?)', id, g);
}
const ADMIN = { role: 3, userId: 'u-admin' };

// --- Tài liệu: [tiêu đề, category, visibility, group, nội dung] ---
const docs = [
  // Công khai (khách hỏi qua kiosk)
  [
    'Giới thiệu Lab',
    'gioi-thieu',
    'public',
    null,
    'Lab Nông nghiệp Thông minh nghiên cứu robot, cảm biến và AI cho nông nghiệp chính xác. Lab thành lập năm 2020 (thông tin giả) với khoảng 20 thành viên.\n\nSứ mệnh: đưa công nghệ tự động hoá đến với người nông dân với chi phí thấp.',
  ],
  [
    'Hướng nghiên cứu',
    'nghien-cuu',
    'public',
    null,
    'Ba hướng chính: (1) robot tự hành trong nhà kính và ruộng; (2) mạng cảm biến đo độ ẩm, đạm, lân, kali của đất; (3) AI chạy trên thiết bị biên như Jetson và Raspberry Pi.',
  ],
  [
    'Dự án: Robot hái dâu',
    'du-an',
    'public',
    null,
    'Dự án robot hái dâu trong nhà kính, dùng thị giác máy tính để nhận biết quả chín. Giai đoạn hiện tại: thử nghiệm bàn kẹp mềm. Dự án mẫu, không có thật.',
  ],
  [
    'Dự án: Mạng cảm biến đất',
    'du-an',
    'public',
    null,
    'Triển khai 30 nút cảm biến đo độ ẩm, đạm, lân, kali và pH của đất, gửi dữ liệu về trạm trung tâm mỗi 6 giờ.',
  ],
  [
    'Dự án: AI biên cho nhà kính',
    'du-an',
    'public',
    null,
    'Chạy mô hình phát hiện sâu bệnh trực tiếp trên Jetson Orin Nano, không cần gửi ảnh lên cloud.',
  ],
  [
    'Thành tựu nổi bật',
    'thanh-tuu',
    'public',
    null,
    'Giải nhì cuộc thi Robot Nông nghiệp Sinh viên 2024 (giả). 6 bài báo hội nghị trong hai năm gần nhất (giả). Một bằng sáng chế đang nộp đơn (giả).',
  ],
  [
    'Liên hệ',
    'lien-he',
    'public',
    null,
    'Địa chỉ: phòng 301, nhà A1 (địa chỉ giả). Email: lab@example.com (giả). Giờ mở cửa: 8:00–17:00 từ thứ Hai đến thứ Sáu.',
  ],
  [
    'Tham quan Lab',
    'lien-he',
    'public',
    null,
    'Khách muốn tham quan vui lòng đăng ký trước 2 ngày qua email. Mỗi đoàn tối đa 10 người, có sinh viên hướng dẫn.',
  ],
  [
    'Tuyển sinh viên nghiên cứu',
    'tuyen-sinh',
    'public',
    null,
    'Lab nhận sinh viên năm 3 và 4 tham gia nghiên cứu mỗi học kỳ. Ưu tiên bạn có nền tảng lập trình hoặc điện tử. Nộp hồ sơ qua email.',
  ],
  [
    'Đối tác và tài trợ',
    'gioi-thieu',
    'public',
    null,
    'Lab hợp tác với một số hợp tác xã nông nghiệp và doanh nghiệp công nghệ (tên đối tác là giả).',
  ],
  // Nội bộ chung (mọi sinh viên)
  [
    'An toàn lab: quy định chung',
    'an-toan',
    'internal',
    null,
    'Luôn đeo thẻ sinh viên. Không ăn uống gần khu vực thiết bị. Biết vị trí bình chữa cháy và lối thoát hiểm.\n\nBáo ngay cho quản lý lab khi có sự cố điện hoặc cháy nổ.',
  ],
  [
    'An toàn điện và pin lithium',
    'an-toan',
    'internal',
    null,
    'Sạc pin LiPo trong túi chống cháy, không sạc qua đêm. Ngắt nguồn trước khi đấu nối mạch. Pin phồng phải báo ngay và bỏ vào thùng cát.',
  ],
  [
    'Quy định đặt lịch thiết bị',
    'lich',
    'internal',
    null,
    'Mỗi lần đặt tối đa 72 giờ. Hủy lịch ít nhất 2 giờ trước giờ bắt đầu để người khác dùng. Server GPU ưu tiên cho huấn luyện mô hình ban đêm.',
  ],
  [
    'Hướng dẫn dùng server GPU',
    'thiet-bi',
    'internal',
    null,
    'Đăng nhập SSH bằng tài khoản được cấp, chạy job trong tmux. Không chiếm GPU khi không có lịch đặt. Lưu dữ liệu trong thư mục /data/<tên-nhóm>.',
  ],
  [
    'Hướng dẫn dùng Jetson Orin Nano',
    'thiet-bi',
    'internal',
    null,
    'Cấp nguồn 19V, nạp JetPack bằng SDK Manager. Dùng chế độ 15W cho thí nghiệm dài. Nhớ gắn quạt tản nhiệt.',
  ],
  [
    'Hướng dẫn dùng Raspberry Pi',
    'thiet-bi',
    'internal',
    null,
    'Dùng Raspberry Pi OS Lite 64-bit. Bật SSH và I2C bằng raspi-config. Sao lưu thẻ nhớ trước khi cập nhật hệ thống.',
  ],
  [
    'Quy trình mượn trả thiết bị',
    'thiet-bi',
    'internal',
    null,
    'Đặt lịch trước qua trợ lý hoặc quản lý lab. Khi nhận thiết bị kiểm tra phụ kiện và ghi tình trạng. Trả lại đúng giờ, thiết bị đã tắt nguồn và vệ sinh.',
  ],
  // Nhóm Robot
  [
    'Robot tự hành: quy trình thí nghiệm',
    'quy-trinh',
    'internal',
    'g-robot',
    'Bước 1: kiểm tra pin trên 80%. Bước 2: đặt robot ở vạch xuất phát và bật chế độ thủ công. Bước 3: chạy 3 vòng thử rồi mới bật tự hành. Luôn có người cầm nút dừng khẩn cấp.',
  ],
  [
    'Robot tự hành: hiệu chuẩn bánh xe và IMU',
    'hieu-chuan',
    'internal',
    'g-robot',
    'Đặt robot trên mặt phẳng, chạy script calib_imu trong 30 giây không chạm vào robot. Đo quãng đường 5 m để hiệu chỉnh hệ số bánh xe, sai số cho phép 2%.',
  ],
  [
    'Robot hái dâu: lịch bảo dưỡng bàn kẹp',
    'bao-duong',
    'internal',
    'g-robot',
    'Vệ sinh bàn kẹp mềm sau mỗi 20 giờ hoạt động. Thay đệm silicon mỗi tháng. Kiểm tra áp suất khí 0,3 bar.',
  ],
  [
    'Nhóm Robot: họp tuần',
    'lich',
    'internal',
    'g-robot',
    'Họp nhóm thứ Ba 14:00 tại phòng 301. Báo cáo tiến độ ngắn 5 phút mỗi người.',
  ],
  // Nhóm Cảm biến đất
  [
    'Hiệu chuẩn cảm biến độ ẩm đất',
    'hieu-chuan',
    'internal',
    'g-soil',
    'Đo giá trị trong không khí khô (0%) và trong nước (100%). Lập đường chuẩn bằng 3 mẫu đất đã biết độ ẩm. Hiệu chuẩn lại mỗi 3 tháng.',
  ],
  [
    'Hiệu chuẩn cảm biến NPK',
    'hieu-chuan',
    'internal',
    'g-soil',
    'Dùng dung dịch chuẩn đạm, lân, kali nồng độ 50, 100, 200 mg/kg. Rửa đầu đo bằng nước cất giữa các lần đo. Ghi hệ số vào bảng hiệu chuẩn chung.',
  ],
  [
    'Quy trình lấy mẫu đất',
    'quy-trinh',
    'internal',
    'g-soil',
    'Lấy mẫu ở 5 điểm mỗi ô thí nghiệm, độ sâu 10–15 cm. Trộn đều, gắn nhãn ô và giờ. Gửi phòng phân tích trong 24 giờ.',
  ],
  [
    'Mạng cảm biến: xử lý sự cố nút mất sóng',
    'bao-duong',
    'internal',
    'g-soil',
    'Kiểm tra pin, ăng-ten và khoảng cách tới trạm. Nếu mất sóng quá 12 giờ, ghi vào nhật ký và thay nút dự phòng.',
  ],
  // Nhóm AI biên
  [
    'Triển khai mô hình lên Jetson',
    'quy-trinh',
    'internal',
    'g-edge',
    'Xuất mô hình sang ONNX, chuyển TensorRT bằng trtexec với FP16. Đo độ trễ trên thiết bị thật trước khi nhận kết quả.',
  ],
  [
    'Quy trình thu thập ảnh sâu bệnh',
    'quy-trinh',
    'internal',
    'g-edge',
    'Chụp ảnh lúc 9:00 và 15:00, độ phân giải 1920x1080. Gắn nhãn bằng công cụ chung. Ảnh có người phải làm mờ mặt trước khi lưu.',
  ],
  [
    'Đo hiệu năng và nhiệt độ',
    'thiet-bi',
    'internal',
    'g-edge',
    'Dùng tegrastats để theo dõi. Nếu nhiệt độ trên 80 độ C kéo dài, giảm chế độ nguồn hoặc thêm quạt.',
  ],
  [
    'Nhóm AI biên: kế hoạch học kỳ',
    'lich',
    'internal',
    'g-edge',
    'Tháng này: tối ưu mô hình phát hiện bệnh lá. Tháng sau: thử nghiệm trên nhà kính thật.',
  ],
  // 5 dự án mẫu (công khai + nội bộ)
  [
    'Dự án AgriBot: robot tự hành đi luống',
    'du-an',
    'public',
    null,
    'AgriBot là robot bốn bánh tự đi dọc luống trong nhà kính, chụp ảnh cây và đo nhiệt độ, độ ẩm không khí để báo cáo hằng ngày. Mục tiêu là thay người đi kiểm tra luống mỗi sáng.\n\nTrạng thái: đang thử nghiệm trong nhà kính số 1. Nhóm phụ trách: Nhóm Robot nông nghiệp.',
  ],
  [
    'AgriBot: chi tiết kỹ thuật và tiến độ',
    'du-an',
    'internal',
    'g-robot',
    'Phần cứng: Jetson Orin Nano #1, lidar 2D và IMU. Mốc: định vị trong luống đạt sai số dưới 5 cm (xong); tự quay đầu cuối luống (đang làm); chạy liên tục 4 giờ (kế hoạch tháng sau).\n\nLỗi đã biết: lidar bị nhiễu khi lá phản xạ mạnh.',
  ],
  [
    'Dự án StrawPick: robot hái dâu',
    'du-an',
    'public',
    null,
    'StrawPick là robot tay máy dùng camera nhận biết quả dâu chín và hái bằng bàn kẹp mềm để không làm dập quả. Trong thử nghiệm trên bàn thí nghiệm, robot hái đúng khoảng 8 trên 10 quả.\n\nTrạng thái: đang thử nghiệm bàn kẹp. Nhóm phụ trách: Nhóm Robot nông nghiệp.',
  ],
  [
    'StrawPick: chi tiết kỹ thuật và tiến độ',
    'du-an',
    'internal',
    'g-robot',
    'Mô hình nhận biết độ chín chạy trên Jetson Xavier NX. Tay máy 5 bậc tự do, bàn kẹp thay đệm silicon mỗi tháng.\n\nViệc cần làm: giảm thời gian mỗi lần hái từ 12 giây xuống 6 giây.',
  ],
  [
    'Dự án SoilNet: mạng cảm biến đất',
    'du-an',
    'public',
    null,
    'SoilNet là mạng 30 nút cảm biến đo độ ẩm, đạm, lân, kali và pH của đất, gửi dữ liệu về trạm trung tâm mỗi 6 giờ qua sóng LoRa. Giúp nông dân biết khi nào cần tưới hoặc bón phân.\n\nTrạng thái: đang chạy trên 3 ô thí nghiệm A, B, C. Nhóm phụ trách: Nhóm Cảm biến đất.',
  ],
  [
    'SoilNet: chi tiết kỹ thuật và vận hành',
    'du-an',
    'internal',
    'g-soil',
    'Trạm trung tâm là Raspberry Pi 5 #1. Cảm biến NPK hiệu chuẩn mỗi 3 tháng, lần gần nhất cách đây 2 tháng.\n\nSự cố thường gặp: nút ở ô C mất sóng khi trời mưa. Dữ liệu lưu trong bảng soil_readings.',
  ],
  [
    'Dự án LeafGuard: phát hiện bệnh lá bằng AI',
    'du-an',
    'public',
    null,
    'LeafGuard gắn camera nhỏ trong nhà kính; mô hình AI chạy ngay trên thiết bị nhận ra lá bị bệnh phổ biến như đốm lá và phấn trắng, không cần gửi ảnh lên mạng. Độ chính xác khoảng 91% trên bộ ảnh thử nghiệm.\n\nTrạng thái: chuẩn bị chạy thử trong nhà kính thật. Nhóm phụ trách: Nhóm AI trên thiết bị biên.',
  ],
  [
    'LeafGuard: chi tiết kỹ thuật và rủi ro',
    'du-an',
    'internal',
    'g-edge',
    'Mô hình YOLO nhỏ chuyển sang TensorRT FP16 chạy trên Jetson Orin Nano #2, độ trễ 38 ms mỗi ảnh. Bộ ảnh 4.200 ảnh, gắn nhãn 3 lớp bệnh.\n\nRủi ro: ảnh chụp buổi chiều bị ngược sáng làm giảm độ chính xác.',
  ],
  [
    'Dự án AquaSmart: tưới tiết kiệm nước',
    'du-an',
    'public',
    null,
    'AquaSmart quyết định khi nào tưới dựa trên độ ẩm đất và dự báo thời tiết, mục tiêu tiết kiệm khoảng 30% nước so với tưới theo giờ cố định.\n\nTrạng thái: giai đoạn mô phỏng, chưa lắp ngoài thực địa. Phối hợp giữa Nhóm Cảm biến đất và Nhóm AI trên thiết bị biên.',
  ],
  [
    'AquaSmart: chi tiết kỹ thuật và tiến độ',
    'du-an',
    'internal',
    'g-soil',
    'Mô phỏng chạy trên Server GPU 2; điều khiển bơm qua Raspberry Pi 4 #2 và rơ-le. Mốc: mô hình mô phỏng (xong); thuật toán điều khiển (đang làm); thử trên ô A (kế hoạch).\n\nCần dữ liệu độ ẩm của SoilNet liên tục ít nhất 30 ngày.',
  ],
];
for (const [title, category, visibility, groupId, text] of docs) {
  rag.upsertDocument(ADMIN, {
    title: `${TAG} ${title}`,
    category,
    visibility,
    groupId,
    body: `${TAG} Đây là dữ liệu giả để thử nghiệm.\n\n${text}`,
    isDummy: true,
  });
}

// --- Thiết bị ---
const devices = [
  ['dev-gpu1', 'Server GPU 1', 'server', 'Phòng server', '2x RTX 4090, 128 GB RAM'],
  ['dev-gpu2', 'Server GPU 2', 'server', 'Phòng server', '1x RTX 3090, 64 GB RAM'],
  ['dev-jorin1', 'Jetson Orin Nano #1', 'jetson', 'Tủ thiết bị biên', '8 GB, JetPack 6'],
  ['dev-jorin2', 'Jetson Orin Nano #2', 'jetson', 'Tủ thiết bị biên', '8 GB, JetPack 6'],
  ['dev-jxav', 'Jetson Xavier NX', 'jetson', 'Tủ thiết bị biên', '16 GB'],
  ['dev-rpi1', 'Raspberry Pi 5 #1', 'raspberry-pi', 'Tủ thiết bị biên', '8 GB'],
  ['dev-rpi2', 'Raspberry Pi 4 #2', 'raspberry-pi', 'Tủ thiết bị biên', '4 GB'],
  ['dev-rpi3', 'Raspberry Pi 4 #3', 'raspberry-pi', 'Tủ thiết bị biên', '4 GB'],
];
for (const [id, name, kind, loc, specs] of devices) {
  run(
    'INSERT INTO devices (id,name,kind,location,specs,is_dummy) VALUES (?,?,?,?,?,1)',
    id,
    `${name} ${TAG}`,
    kind,
    loc,
    specs,
  );
}

// --- Số liệu đất (14 ngày x 3 ô, mỗi 6 giờ; sinh tất định) ---
const base = Date.now();
let seedN = 7;
const rnd = () => (seedN = (seedN * 16807) % 2147483647) / 2147483647;
const ins = db.prepare(
  'INSERT INTO soil_readings (plot,taken_at,moisture_pct,nitrogen_mgkg,phosphorus_mgkg,potassium_mgkg,ph,temp_c,is_dummy) VALUES (?,?,?,?,?,?,?,?,1)',
);
db.exec('BEGIN');
for (const [pi, plot] of ['A', 'B', 'C'].entries()) {
  for (let h = 14 * 24; h >= 0; h -= 6) {
    const t = new Date(base - h * 36e5);
    const day = Math.sin((t.getUTCHours() / 24) * 2 * Math.PI);
    ins.run(
      `Ô ${plot} ${TAG}`,
      t.toISOString(),
      +(35 + pi * 5 + 6 * Math.sin(h / 40) + rnd() * 2).toFixed(1),
      +(42 + pi * 6 + rnd() * 4).toFixed(1),
      +(18 + pi * 2 + rnd() * 2).toFixed(1),
      +(120 + pi * 10 + rnd() * 8).toFixed(1),
      +(6.2 + pi * 0.2 + rnd() * 0.2).toFixed(2),
      +(24 + 4 * day + rnd()).toFixed(1),
    );
  }
}
db.exec('COMMIT');

// --- Robot ---
const robots = [
  ['rb-1', 'Robot tự hành R1', 'đang chạy', 76, 'Luống 3, nhà kính 1', 'Đang thử nghiệm quỹ đạo'],
  ['rb-2', 'Robot hái dâu S1', 'đang sạc', 34, 'Trạm sạc', 'Chờ thay đệm silicon'],
  ['rb-3', 'Robot phun R2', 'bảo trì', 0, 'Xưởng cơ khí', 'Thay bơm'],
];
for (const [id, name, status, bat, loc, note] of robots) {
  run(
    'INSERT INTO robots (id,name,status,battery_pct,location,note,is_dummy) VALUES (?,?,?,?,?,?,1)',
    id,
    `${name} ${TAG}`,
    status,
    bat,
    loc,
    note,
  );
}

// --- Lịch làm việc (7 ngày tới) ---
const dayStr = (d) => new Date(base + d * 864e5).toISOString().slice(0, 10);
const sched = [
  [1, '14:00', '15:00', 'Họp nhóm Robot', 'g-robot'],
  [2, '09:00', '11:00', 'Lấy mẫu đất ô A, B, C', 'g-soil'],
  [3, '13:30', '16:30', 'Thử nghiệm Jetson trong nhà kính', 'g-edge'],
  [4, '08:30', '09:30', 'Bảo dưỡng robot R2', 'g-robot'],
  [5, '10:00', '11:30', 'Seminar toàn lab', null],
  [6, '15:00', '16:00', 'Tham quan Lab (khách)', null],
];
for (const [d, s, e, title, g] of sched) {
  run(
    'INSERT INTO work_schedule (day,start_time,end_time,title,group_id,is_dummy) VALUES (?,?,?,?,?,1)',
    dayStr(d),
    s,
    e,
    `${title} ${TAG}`,
    g,
  );
}

// --- Vài lượt đặt lịch mẫu ---
const at = (dayOffset, hour) =>
  new Date(Date.parse(dayStr(dayOffset) + 'T00:00:00Z') + hour * 36e5).toISOString();
const bk = [
  ['dev-gpu1', 'u-chi', at(1, 20), at(2, 6), 'Huấn luyện mô hình bệnh lá'],
  ['dev-jorin1', 'u-chi', at(2, 8), at(2, 12), 'Đo độ trễ TensorRT'],
  ['dev-rpi1', 'u-binh', at(1, 8), at(1, 17), 'Trạm thu cảm biến đất'],
  ['dev-gpu2', 'u-an', at(3, 9), at(3, 18), 'Mô phỏng robot'],
];
for (const [d, u, s, e, p] of bk) {
  run(
    'INSERT INTO bookings (device_id,user_id,start_at,end_at,purpose,is_dummy) VALUES (?,?,?,?,?,1)',
    d,
    u,
    s,
    e,
    `${p} ${TAG}`,
  );
}

const n = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
console.log(
  `Đã nạp dữ liệu giả vào ${DEFAULT_DB}: ${n('documents')} tài liệu, ${n('chunks')} chunk, ${n('soil_readings')} số liệu đất, ` +
    `${n('devices')} thiết bị, ${n('bookings')} lịch đặt, ${n('users')} người dùng, ${n('groups')} nhóm.`,
);
