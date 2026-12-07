# Nothing-P • Siêu Tầm Phim (Cloudflare Worker & Docker Addon)

Stremio / Nuvio addon cho nguồn **Siêu Tầm Phim** (`sieutamphim.cloud` / cổng chính thức `sieutamphim.pro`) — chuyên phim Lồng Tiếng & Thuyết Minh HD/Full HD.

## Tính năng
- Tự động lấy danh sách cổng chống chặn & bắt tay xác thực chính thức từ `https://www.sieutamphim.pro/`.
- Ảnh poster/background tải thẳng qua `server.sieutamphim.art` (`HTTP 200 image/webp`, không bị chặn nhà mạng VN).
- 5 Catalog: **Phim Lẻ**, **Phim Bộ**, **Lồng Tiếng**, **Thuyết Minh**, **Mới Cập Nhật** + tìm kiếm & phân trang.
- Hỗ trợ **8 server**:
  - **HX (AbyssCDN):** MP4 trực tiếp `1080p` / `720p` / `360p`
  - **NC (NguonC / streamc.xyz):** HLS trực tiếp chuẩn MPEG-TS
  - **LV (LoadVid):** HLS `/lv/<hash>.m3u8`
  - **KP (KKPhim):** HLS `1080p`
  - **VS (VSmov):** HLS tự động gỡ lớp ngụy trang PNG → MPEG-TS (`/vs/` + `/vs-seg/`)
  - **VH (VidHold), OK (OK.ru), GJ (GanJingWorld):** HLS trực tiếp
- Tương thích ID chéo: `stp:<slug>`, `tmdb:<id>`, `imdb:tt<id>`, `tt<id>`.

## Chạy bằng Docker (Khuyên dùng cho HX & NC ổn định 100%)
`server.js` không cần cài npm package và tự dùng `curl` (HTTP/2 OpenSSL) cho `abysscdn.com` & `streamc.xyz` để tránh lỗi chập chờn Bot Management của Cloudflare Worker.

```bash
git clone https://github.com/anpham14121993-cloud/NothingP-SieuTamPhim.git
cd NothingP-SieuTamPhim
docker compose up -d --build
```

Sau khi chạy:
- Mở trình duyệt: `http://<IP-máy-chủ>:7000/`
- Link Manifest Stremio: `http://<IP-máy-chủ>:7000/manifest.json`
- Healthcheck: `http://<IP-máy-chủ>:7000/health`

### Reverse Proxy HTTPS (Nginx cho Stremio/Nuvio từ xa)
```nginx
location / {
    proxy_pass http://127.0.0.1:7000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
}
```

### Biến môi trường tùy chọn
- `PORT`: cổng lắng nghe (mặc định `7000`)
- `ADDON_SECRET`: khóa ký cố định cho token `/vs/` & `/p/` (khuyên đặt cố định trong production)
- `TMDB_KEY`: TMDB API key riêng (tùy chọn)
- `UPSTREAM_PROXY`: HTTP/SOCKS5 proxy dùng cho `curl` nếu chạy trên VPS cloud bị chặn IP datacenter

## Triển khai Cloudflare Worker
```bash
npm install
npx wrangler deploy
```
Hoặc push lên GitHub với `CLOUDFLARE_API_TOKEN` & `CLOUDFLARE_ACCOUNT_ID` trong Repository Secrets để GitHub Actions tự deploy.
