# Cloudflare Tunnel（盲點 17）

網站入口改走 Cloudflare Tunnel，PPPoE 撥不上或 IP 變動不再讓網站 522。
Tunnel 只取代 HTTP 入口：coturn TURN（3478、49160–49260 UDP）與 LiveKit
（7881/7882 UDP）不能走 Tunnel，`turn.kolecion.cc` 的 DDNS 與固定 IP 仍要保留。

## 1. Cloudflare 後台建 tunnel

Zero Trust → Networks → Tunnels → Create tunnel（Cloudflared 型）→
名稱 `kolecion` → 複製 token（只顯示一次）。
不要照網站指示裝 Windows 版 cloudflared，我們用 Docker 版。

## 2. token 放 .env

部署資料夾 `.env` 加一行（不要進 git、不要貼聊天）：

```
CLOUDFLARE_TUNNEL_TOKEN=<token>
```

## 3. 啟動 cloudflared

```
docker compose --profile tunnel up -d cloudflared
docker compose logs cloudflared
```

log 出現 `Registered tunnel connection`（通常 4 條）代表連上了。

## 4. 先用測試網域驗證，再切正式網域

後台 tunnel 的 Public Hostname 先加：

- `tunnel-test.kolecion.cc` → `http://nginx:80`

驗證 `https://tunnel-test.kolecion.cc/api/health` 回 200、能登入後，
再加正式網域（這步會把 DNS 改成 CNAME 指向 tunnel）：

- `kolecion.cc` → `http://nginx:80`
- `tk.kolecion.cc` → `http://nginx:80`（若還在用）

切換前先記錄現有 DNS 設定（A record 指向的 IP、proxied 狀態），回退要用。

## 5. 切換後驗證

- 外網開站、登入、聊天室 WebSocket、LINE callback、推播
- `docker compose stop cloudflare-ddns` 後網站仍正常
- 模擬 PPPoE 斷線，網站仍開（TURN 通話除外）

## 6. 收尾（第 19 項定案，已做進 patch）

- compose：cloudflared 拿掉 profile 成正式服務、nginx 只綁 `127.0.0.1:80`、
  刪網站 `cloudflare-ddns` 服務；`cloudflare-ddns-turn` 與 PPPoE 撥號保留（TURN UDP 直連）。
- deploy 的 up 清單加入 `cloudflared`（workflow patch）。
- 本機：關路由器 80 port forward；更新排程指向的 pppoe-ddns.ps1（改拉 turn DDNS）；
  刪舊 cloudflare-ddns 容器。

## 回退

Cloudflare DNS 把 `kolecion.cc` 改回 A record 指向 PPPoE IP（proxied）、
啟動 `cloudflare-ddns`、確認排程有撥號；cloudflared 停掉即可，
app / nginx 不用動。
