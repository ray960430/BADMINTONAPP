# 羽你約苗栗 v2.0

Flask + SQLite 羽球資訊與戰績網站，包含苗栗場館／器材查詢、雙制計分板、個人收藏與歷史戰績。前端使用 HTML、Tailwind CSS、原生 JavaScript、Chart.js 與 html2canvas。

## 本機啟動

需要 Python 3.10 或更新版本。

```bash
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

設定環境變數 `SECRET_KEY`（可複製 `.env.example` 作為參考；應用程式不再載入 dotenv），然後啟動：

```bash
python app.py
```

開啟 http://127.0.0.1:5000 。`badminton.db` 會在首次啟動時建立。場館資料直接讀取根目錄 `miaoli_badminton_venues_shops.csv`；請保留這份來源資料。前端依賴 CDN 提供 Tailwind CSS、Chart.js 與 html2canvas。

## 功能

- 16 鄉鎮、多類別篩選、校園開放過濾、關鍵字搜尋、來源與 Google 地圖連結。
- 2027 BWF 3×15 與彈性計分，包含局末／賽末點狀態、Undo、發球區視覺化、計時、逐局走勢圖與 PNG 戰報。
- 輕量帳號只收自訂暱稱及密碼；密碼以 Werkzeug 安全雜湊保存。登入後可管理收藏與戰績。

## 快速檢查

```bash
python -m compileall app.py
python -c "from app import app, load_and_filter_venues; c=app.test_client(); print(c.get('/api/venues').status_code, len(load_and_filter_venues()))"
```

API 預期回傳 HTTP 200，CSV 有 56 筆資料列。瀏覽器中可操作兩種計分制、局末點、下一局、Undo、歷史紀錄與戰報下載。

## Render 部署

1. 將專案推送到 GitHub，確認 CSV、`app.py`、`templates/` 與 `static/` 都納入版本控制；勿提交 `.env` 或 `badminton.db`。
2. 在 Render 建立 **Web Service** 並連接儲存庫。
3. 設定：
   - **Build Command**：`pip install -r requirements.txt`
   - **Start Command**：`gunicorn app:app`
4. 設定 `SECRET_KEY` 為長且隨機的值。Render Free 的本機檔案系統會在重新部署、重啟或休眠後清除，且 Free Web Service 不支援持久化磁碟。若要保留免費方案，請使用外部 PostgreSQL：
   - 建立 [Neon Free](https://neon.tech/) PostgreSQL 專案，複製 TLS/SSL 連線字串。
   - 在 Render 的 **Environment** 設定 `DATABASE_URL`，值填入連線字串。這是秘密，請只存在 Render 環境變數，不要提交到 GitHub 或貼到聊天訊息。
   - 重新部署後，程式會在 Neon 建立資料表。設定 `DATABASE_URL` 時會員帳號、密碼雜湊、收藏與戰績會存入該 Neon 專案；資料庫閒置縮放至零時資料仍保留。Free 方案目前每專案含 1 GB 儲存、每月 100 CU-hours 與 5 GB 對外傳輸；達到額度時資料庫可能暫停處理請求。
   - Render 上現有 SQLite 資料不會自動搬到新的 Neon 資料庫；Neon 啟用後需要重新註冊帳號。若希望資料留在 Render 本機，則需升級到支援磁碟的付費方案，設定掛載路徑 `/var/data` 與 `DATABASE_PATH=/var/data/badminton.db`。
5. 部署後檢查 `/` 與 `/api/venues`。
