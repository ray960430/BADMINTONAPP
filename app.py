import csv
import json
import os
import secrets
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlencode

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session
from werkzeug.security import check_password_hash, generate_password_hash

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:  # Gemini is optional at runtime; local advisor always works.
    genai = None
    genai_types = None

BASE_DIR = Path(__file__).resolve().parent
CSV_PATH = BASE_DIR / "miaoli_badminton_venues_shops.csv"
DB_PATH = Path(os.environ.get("DATABASE_PATH", BASE_DIR / "badminton.db"))
CATEGORY_OPTIONS = ["公立與校園羽球場館", "商業羽球館與常態零打", "羽球器材與專業穿線店"]
load_dotenv(BASE_DIR / ".env")
app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY") or secrets.token_hex(32)
app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax")


def load_and_filter_venues(districts=None, categories=None, open_only=False, keyword=None):
    """Load source CSV and filter by district/category/open status/search term."""
    districts = [districts] if isinstance(districts, str) else (districts or [])
    categories = [categories] if isinstance(categories, str) else (categories or [])
    fields = ["名稱", "完整地址", "零打資訊或服務項目", "場地與營業特色", "租借資訊或常態開放時間"]
    result = []
    with CSV_PATH.open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            if districts and row.get("鄉鎮市區") not in districts:
                continue
            if categories and row.get("類別") not in categories:
                continue
            if open_only and "不對外開放" in " ".join(row.values()):
                continue
            if keyword and not any(keyword.casefold() in (row.get(k) or "").casefold() for k in fields):
                continue
            row["google_maps_url"] = "https://www.google.com/maps/search/?api=1&" + urlencode({"query": f"{row.get('完整地址', '')} {row.get('名稱', '')}"})
            result.append(row)
    return result


def _db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    with _db() as db:
        db.executescript("""
        CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS favorites (user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, venue_id TEXT NOT NULL, PRIMARY KEY(user_id, venue_id));
        CREATE TABLE IF NOT EXISTS match_history (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, ruleset TEXT NOT NULL, match_type TEXT NOT NULL, team_a TEXT NOT NULL, team_b TEXT NOT NULL, scores_json TEXT NOT NULL, duration_seconds INTEGER NOT NULL, points_json TEXT NOT NULL, created_at TEXT NOT NULL);
        """)


def toggle_favorite(user_id, venue_id):
    with _db() as db:
        exists = db.execute("SELECT 1 FROM favorites WHERE user_id=? AND venue_id=?", (user_id, str(venue_id))).fetchone()
        if exists:
            db.execute("DELETE FROM favorites WHERE user_id=? AND venue_id=?", (user_id, str(venue_id)))
            return False
        db.execute("INSERT INTO favorites(user_id,venue_id) VALUES(?,?)", (user_id, str(venue_id)))
        return True


def save_match_record(user_id, data):
    with _db() as db:
        cur = db.execute("INSERT INTO match_history(user_id,ruleset,match_type,team_a,team_b,scores_json,duration_seconds,points_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)", (
            user_id, str(data.get("ruleset", "彈性計分模式"))[:100], str(data.get("match_type", "單打"))[:30],
            str(data.get("team_a", "A 方"))[:80], str(data.get("team_b", "B 方"))[:80],
            json.dumps(data.get("scores", []), ensure_ascii=False), max(0, int(data.get("duration_seconds", 0))),
            json.dumps(data.get("points", []), ensure_ascii=False), datetime.now(timezone.utc).isoformat()))
        return cur.lastrowid


def get_user_records(user_id):
    with _db() as db:
        rows = db.execute("SELECT * FROM match_history WHERE user_id=? ORDER BY id DESC", (user_id,)).fetchall()
        return [{**dict(r), "scores": json.loads(r["scores_json"]), "points": json.loads(r["points_json"])} for r in rows]


def ask_badminton_advisor(districts, level, need_type, user_question):
    venues = load_and_filter_venues(districts=districts)
    context = [{k: v for k, v in row.items() if k in ("編號", "名稱", "鄉鎮市區", "完整地址", "類別", "零打資訊或服務項目", "場地與營業特色", "資料來源網址", "租借資訊或常態開放時間", "預約或聯絡電話", "營業或開放時間", "google_maps_url")} for row in venues]
    prompt = f"使用者程度：{level}\n諮詢目的：{need_type}\n問題：{user_question}\n唯一場館資料：{json.dumps(context, ensure_ascii=False)}"
    key = os.environ.get("GEMINI_API_KEY")
    if key and genai:
        try:
            client = genai.Client(api_key=key)
            system_prompt = "你是羽你約苗栗AI顧問，以親切專業的苗栗在地學長口吻回答。只能依據本次提供的 CSV 場館資料，不可編造店家或地址。遇資訊不一致或穿線證據較久（艾町羽球、成功體育用品社、玉山頭份店等），主動提醒「建議先電話確認現況與穿線服務」。每次推薦場館須附「實際臨打場次與開放時段以官方／現場公告為準」。沒有適合資料要坦白說明。"
            response = client.models.generate_content(model="gemini-flash-latest", contents=prompt,
                config=genai_types.GenerateContentConfig(system_instruction=system_prompt))
            return {"answer": response.text, "venues": context, "source": "gemini"}
        except Exception:
            pass
    picks = context[:8]
    lines = [f"依照你選的地區與「{need_type}」需求，這裡是資料庫中可參考的項目："]
    for v in picks:
        lines.append(f"• {v['名稱']}（{v['鄉鎮市區']}）｜{v.get('零打資訊或服務項目','')}｜{v.get('租借資訊或常態開放時間','')}\n地址：{v.get('完整地址','')}\n地圖：{v.get('google_maps_url','')}\n來源：{v.get('資料來源網址','')}")
    if not picks:
        lines.append("目前所選鄉鎮沒有找到資料，試著擴大鄉鎮範圍看看。")
    if any(any(s in (v.get("名稱", "") + v.get("場地與營業特色", "")) for s in ("艾町羽球", "成功體育用品社", "玉山")) for v in picks):
        lines.append("提醒：相關資訊可能不一致或較久，建議先電話確認現況與穿線服務。")
    lines.append("實際臨打場次與開放時段以官方／現場公告為準。")
    return {"answer": "\n\n".join(lines), "venues": picks, "source": "local"}


def _json_body():
    return request.get_json(silent=True) or {}


@app.get("/api/meta")
def meta_api():
    rows = load_and_filter_venues()
    return jsonify({"districts": sorted({r["鄉鎮市區"] for r in rows}), "categories": CATEGORY_OPTIONS, "count": len(rows)})


def _logged_in():
    return session.get("user_id")


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/venues")
def venues_api():
    rows = load_and_filter_venues(request.args.getlist("districts"), request.args.getlist("categories"), request.args.get("open_only") == "true", request.args.get("keyword"))
    return jsonify({"venues": rows, "count": len(rows), "districts": sorted({r["鄉鎮市區"] for r in load_and_filter_venues()}), "categories": CATEGORY_OPTIONS})


@app.post("/api/advisor")
def advisor_api():
    d = _json_body()
    return jsonify(ask_badminton_advisor(d.get("districts"), d.get("level", "新手"), d.get("need_type", "今晚找零打場館"), d.get("user_question", "")))


@app.post("/api/register")
def register_api():
    d = _json_body(); username = str(d.get("username", "")).strip(); password = str(d.get("password", ""))
    if not 2 <= len(username) <= 30 or not 8 <= len(password) <= 128:
        return jsonify({"error": "帳號需 2–30 字，密碼需 8–128 字。"}), 400
    try:
        with _db() as db:
            cur = db.execute("INSERT INTO users(username,password_hash,created_at) VALUES(?,?,?)", (username, generate_password_hash(password), datetime.now(timezone.utc).isoformat()))
        session["user_id"] = cur.lastrowid; session["username"] = username
        return jsonify({"username": username}), 201
    except sqlite3.IntegrityError:
        return jsonify({"error": "這個帳號已被使用。"}), 409


@app.post("/api/login")
def login_api():
    d = _json_body()
    with _db() as db: user = db.execute("SELECT * FROM users WHERE username=?", (str(d.get("username", "")).strip(),)).fetchone()
    if not user or not check_password_hash(user["password_hash"], str(d.get("password", ""))): return jsonify({"error": "帳號或密碼不正確。"}), 401
    session["user_id"] = user["id"]; session["username"] = user["username"]
    return jsonify({"username": user["username"]})


@app.post("/api/logout")
def logout_api():
    session.clear(); return jsonify({"ok": True})


@app.route("/api/favorites", methods=["GET", "POST", "DELETE"])
def favorites_api():
    user_id = _logged_in()
    if not user_id: return jsonify({"error": "請先登入。"}), 401
    if request.method == "POST":
        d = _json_body(); return jsonify({"saved": toggle_favorite(user_id, d.get("venue_id", ""))})
    if request.method == "DELETE":
        d = _json_body()
        with _db() as db: db.execute("DELETE FROM favorites WHERE user_id=? AND venue_id=?", (user_id, str(d.get("venue_id", ""))))
        return jsonify({"ok": True})
    with _db() as db: ids = [r[0] for r in db.execute("SELECT venue_id FROM favorites WHERE user_id=?", (user_id,))]
    rows = load_and_filter_venues()
    return jsonify({"favorites": [r for r in rows if r.get("編號") in ids]})


@app.route("/api/matches", methods=["GET", "POST"])
def matches_api():
    user_id = _logged_in()
    if not user_id: return jsonify({"error": "請先登入。"}), 401
    if request.method == "POST": return jsonify({"id": save_match_record(user_id, _json_body())}), 201
    return jsonify({"matches": get_user_records(user_id)})


@app.get("/api/session")
def session_api(): return jsonify({"username": session.get("username")})


init_db()
if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 5000)), debug=os.environ.get("FLASK_DEBUG") == "1")
