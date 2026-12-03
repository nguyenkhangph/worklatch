# WorkLatch: hướng dẫn nội bộ

Hạn nộp DoraHacks: **03:00 ngày 06/12/2026 (giờ Việt Nam)**. Nên nộp trước 22:00 ngày 05/12.

## Trạng thái

- Đang chạy thật trên **Ethereum Sepolia + Reactive Lasna**:
  - Escrow (Sepolia): `0xff94A5F9CF0b0B0b77b62B625b1D243A5D29e667`
  - Reactive (Lasna): `0x1959FD38Ff664169D204179fAA41F974BD546814`
- Job #1 (client im lặng) đã chạy trọn vòng: origin → `react()` → callback. Đủ điều kiện Execution.
- 31 test Foundry pass.
- Web có chốt 3D, sơ đồ động, trang job đọc dữ liệu thật trên chain.

## Còn lại

1. **Quay video** (dưới 3 phút) theo kịch bản bên dưới. Upload YouTube ở chế độ Unlisted.
2. Chạy `BRANCH=approve`, `refund`, `dispute` với `./scripts/demo.sh`, dán bảng tx vào mục **For judges** trong README.
3. Push repo **public** lên GitHub. **Không push file `.env`** (đã có trong `.gitignore`).
4. Deploy web: `cd web && npm run build`, đưa thư mục `web/dist` lên Vercel. Điền link vào README.
5. Nộp DoraHacks: link repo, 2 địa chỉ contract, tx hash, link video.

## Mở lại môi trường sau khi tắt máy

```bash
wsl -d Ubuntu
cd ~/worklatch && set -a && source .env && set +a     # cửa sổ 1: lệnh demo
cd ~/worklatch/web && npm run dev                     # cửa sổ 2: web, để nguyên
```

## Kịch bản video (dưới 3 phút)

| Thời gian | Màn hình | Lời |
|---|---|---|
| 0:00–0:20 | Trang chủ. Để chiếc chốt diễn tới đoạn chấm sáng bay từ "Reactive" tới chốt | "WorkLatch is an escrow that pays itself. A freelancer sends one link, the client funds it once. If nobody objects before the review window closes, Reactive Network releases the payment. That light is the Reactive callback crossing chains." |
| 0:20–1:20 | Terminal: `BRANCH=approve ./scripts/demo.sh` | "The freelancer creates a job, the client funds it, the freelancer submits a file hash, and the client approves. From here nobody sends another transaction." Khi bảng hiện: "Origin on Sepolia, react on Lasna, callback on Sepolia." |
| 1:20–2:20 | `#/job/1`: nhánh Silent, chốt 3D, cuộn xuống On-chain proof | "This job took the silent path. When the review window ended, the Cron heartbeat on Lasna paid the freelancer. Every step is on-chain and verified with rnk_getCallBackLogs." |
| 2:20–2:50 | `#/job/2`: nhánh Approved, đồng xu phía freelancer, footer "Cron off" | "Approve pays instantly. Disputes block auto-pay, missed deadlines refund the client. Reactive only subscribes to Cron while a job is pending, so an idle WorkLatch costs nothing. 31 tests cover every branch." |
| 2:50–3:00 | | "Thanks!" |
