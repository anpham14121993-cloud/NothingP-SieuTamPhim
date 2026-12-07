# Nothing-P • Siêu Tầm Phim (Cloudflare Worker Addon)

Stremio / Nuvio addon cho nguồn **Siêu Tầm Phim** (`sieutamphim.cloud` / cổng chính thức `sieutamphim.pro`) — chuyên phim Lồng Tiếng & Thuyết Minh HD/Full HD.

## Tính năng
- Tự động lấy danh sách cổng chống chặn & bắt tay xác thực chính thức từ `https://www.sieutamphim.pro/`.
- 5 Catalog: **Phim Lẻ**, **Phim Bộ**, **Lồng Tiếng**, **Thuyết Minh**, **Mới Cập Nhật** + hỗ trợ tìm kiếm & phân trang.
- Giải mã trực tiếp 2 nguồn phát chính:
  - **HX Server (AbyssCDN):** giải mã AES-256-CTR ra luồng **MP4 trực tiếp** (`1080p` / `720p` / `360p`), phát trực tiếp qua `proxyHeaders` (0 băng thông qua Worker) + tùy chọn relay có chữ ký `/p/<token>.mp4` cho Stremio Web.
  - **LV Server (LoadVid):** phát HLS qua route `/lv/<hash>.m3u8` (segment phát trực tiếp từ CDN, 0 băng thông qua Worker).
- Tương thích ID chéo: `stp:<slug>`, `tmdb:<id>`, `imdb:tt<id>`, `tt<id>`.

## Triển khai
```bash
npm install
npx wrangler deploy
```
Hoặc push lên GitHub với `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` trong Repository Secrets để tự động deploy qua GitHub Actions.

*(Tùy chọn)* Cấu hình biến môi trường `ADDON_SECRET` và `TMDB_KEY` trong Cloudflare Workers Settings.
