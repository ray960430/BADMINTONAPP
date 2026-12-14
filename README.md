# 苗栗羽球全攻略整合網（Miaoli Badminton Hub）

Flask + SQLite 的苗栗羽球資訊站，整合場館／穿線查詢、羽你約苗栗AI顧問、雙制計分板、收藏與戰績。

## 本機啟動

需求：Python 3.10 或更新版本。

```bash
python -m venv venv
# Windows: venv\Scripts\activate
# macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
```

複製 `.env.example` 為 `.env`，設定 `SECRET_KEY`；使用 Gemini 顧問時再填入 `GEMINI_API_KEY`。未設定金鑰時會自動使用本地資料規則引擎。接著執行：

```bash
python app.py
```

瀏覽 http://127.0.0.1:5000 。SQLite 資料庫 `badminton.db` 會在首次啟動時建立。前端使用 CDN 提供 Tailwind CSS、Chart.js 與 html2canvas，因此瀏覽器需能連線至 CDN。

## 功能與資料

- 場館資料來自根目錄 `miaoli_badminton_venues_shops.csv`，提供多鄉鎮／類別篩選、關鍵字搜尋、來源和地圖連結。
- 帳號只收集自訂暱稱與密碼；密碼以 Werkzeug 安全雜湊保存。
- 訪客可使用計分板；登入後可保存收藏和比賽結果。
- 若外部 CSV 有更新，請保留原始欄位和資料列，直接更新同名 CSV。

## 測試方式

```bash
python -m compileall app.py
python -c "from app import app, load_and_filter_venues; c=app.test_client(); print(c.get('/api/venues').status_code, len(load_and_filter_venues()))"
```

預期 `/api/venues` 回傳 HTTP 200；筆數應與 CSV 資料列一致。會員流程可透過註冊、收藏場館、保存比賽、登出後再登入確認資料持久化。

## Render 部署

1. 將專案推送至 GitHub，確認 CSV、`app.py`、templates 與 static 資料夾都已納入版本控制；不要提交 `.env` 或 `badminton.db`。
2. 在 Render 建立 **Web Service** 並連接 GitHub 儲存庫。
3. 設定：
   - **Build Command**：`pip install -r requirements.txt`
   - **Start Command**：`gunicorn app:app`
4. 在 Render Environment 設定 `SECRET_KEY`（長且隨機）與可選的 `GEMINI_API_KEY`。
5. 部署後以 `/` 與 `/api/venues` 確認服務正常。

Render 一般 Web Service 的本機檔案系統可能在重新部署時重置；若要長期保存會員、收藏與戰績，請為服務掛載持久化磁碟，並設定 `DATABASE_PATH` 為該磁碟掛載路徑下的 `badminton.db`。目前程式預設資料庫放在專案根目錄，適合本機或有持久化磁碟的部署。
