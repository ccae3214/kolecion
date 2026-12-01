import base64
import hashlib
import hmac
import json
import os
import sys
from datetime import date, datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest

from app import create_app
from commands import Bot
from config import Config
from db import SHARED_LEDGER, Store
from reminders import bills_due_on, effective_due_day, run_daily_reminders

TZ = ZoneInfo("Asia/Taipei")
U = "Uabc"


class FakeLine:
    def __init__(self):
        self.replies, self.pushes, self.fail = [], [], False

    def reply(self, token, text):
        self.replies.append((token, text))

    def push(self, user_id, text):
        if self.fail:
            raise RuntimeError("boom")
        self.pushes.append((user_id, text))


@pytest.fixture
def store():
    return Store(":memory:")


@pytest.fixture
def bot(store):
    return Bot(store)


# ---- expenses -------------------------------------------------------------
def test_expense_formats(bot):
    d = date(2026, 11, 12)
    for text in ["午餐 120", "午餐120", "記 午餐 120", "記帳 午餐 120元", "午餐　１２０"]:
        assert "已記帳" in bot.handle(U, text, d)
    r = bot.handle(U, "7-11 咖啡 50", d)
    assert "7-11 咖啡" in r and "NT$50" in r


def test_expense_total_and_month(bot):
    d = date(2026, 11, 12)
    bot.handle(U, "午餐 100", d)
    r = bot.handle(U, "午餐 1,200", d)
    assert "今日累計 NT$1,300" in r
    month = bot.handle(U, "本月", d)
    assert "NT$1,300" in month and "午餐" in month
    assert "NT$1,300" in bot.handle(U, "今天", d)


def test_invalid_amount_and_unknown(bot):
    d = date(2026, 11, 12)
    assert "金額" in bot.handle(U, "午餐 0", d)
    assert "看不懂" in bot.handle(U, "你好", d)


def test_everyone_shares_the_same_ledger(bot):
    d = date(2026, 11, 12)
    bot.handle(U, "午餐 100", d)
    assert "午餐" in bot.handle("Uother", "今天", d)
    assert "NT$300" in bot.handle("Uother", "晚餐 200", d)
    assert "已刪除" in bot.handle("Uother", "刪除記帳 1", d)
    assert "找不到" in bot.handle(U, "刪除記帳 1", d)


def test_group_and_private_chat_share_data(bot):
    d = date(2026, 11, 12)
    G = "Cgroup1"
    assert "已記帳" in bot.handle(G, "午餐 120", d, is_group=True)
    assert "午餐" in bot.handle(U, "今天", d)
    bot.handle(U, "新增帳單 房租 15000 5", d)
    assert "房租" in bot.handle(G, "帳單", d, is_group=True)


def test_group_ignores_unrecognised_chatter(bot):
    d = date(2026, 11, 12)
    assert bot.handle("Cgroup1", "大家晚上好", d, is_group=True) is None
    assert "看不懂" in bot.handle(U, "大家晚上好", d)


# ---- bills ----------------------------------------------------------------
def test_bill_lifecycle(bot):
    d = date(2026, 11, 12)
    assert "已新增帳單 #1" in bot.handle(U, "新增帳單 房租 15000 12", d)
    assert "每月12號" in bot.handle(U, "帳單", d)
    assert "房租" in bot.handle(U, "今日帳單", d)

    assert "已付 房租" in bot.handle(U, "已付 1", d)
    assert "已經標記" in bot.handle(U, "已付 1", d)
    assert "沒有要付" in bot.handle(U, "今日帳單", d)
    assert "NT$15,000" in bot.handle(U, "今天", d)  # auto-recorded expense
    assert "✅已付" in bot.handle(U, "帳單", d)

    # next month it is due (and unpaid) again
    assert "房租" in bot.handle(U, "今日帳單", date(2026, 12, 12))
    assert "已刪除" in bot.handle(U, "刪除帳單 1", d)


def test_month_end_clamp(store):
    assert effective_due_day(31, 2026, 2) == 28
    assert effective_due_day(31, 2026, 4) == 30
    assert effective_due_day(31, 2024, 2) == 29
    store.add_bill(U, "信用卡", 3000, 31)
    assert len(bills_due_on(store, U, date(2026, 2, 28))) == 1
    assert len(bills_due_on(store, U, date(2026, 2, 27))) == 0
    assert len(bills_due_on(store, U, date(2026, 1, 31))) == 1


# ---- reminders ------------------------------------------------------------
def test_reminder_sent_once_per_day(store):
    store.add_user(U)
    store.add_user("Uother")
    store.add_bill(SHARED_LEDGER, "網路費", 599, 12)
    line = FakeLine()
    now = datetime(2026, 11, 12, 8, 0, tzinfo=TZ)

    r1 = run_daily_reminders(store, line, now)
    r2 = run_daily_reminders(store, line, now)
    assert r1["sent"] == 2 and r2["sent"] == 0  # shared bills: everyone is told once
    assert {u for u, _ in line.pushes} == {U, "Uother"}
    assert all("網路費" in text for _, text in line.pushes)


def test_reminders_go_to_the_group_only_when_there_is_one(store):
    store.add_user(U)
    store.add_user("Cgroup1")
    store.add_bill(SHARED_LEDGER, "電費", 800, 12)
    line = FakeLine()
    r = run_daily_reminders(store, line, datetime(2026, 11, 12, 8, 0, tzinfo=TZ))
    assert r["sent"] == 1
    assert [u for u, _ in line.pushes] == ["Cgroup1"]


def test_merge_into_folds_old_per_user_data(store):
    store.add_expense("Uold1", 100, "午餐", date(2026, 11, 12))
    store.add_bill("Uold2", "房租", 15000, 5)
    store.merge_into(SHARED_LEDGER)
    store.merge_into(SHARED_LEDGER)  # idempotent
    assert len(store.expenses_between(SHARED_LEDGER, date(2026, 11, 12), date(2026, 11, 12))) == 1
    assert len(store.list_bills(SHARED_LEDGER)) == 1
    assert store.list_bills("Uold2") == []


def test_reminder_skips_paid_and_retries_failures(store):
    store.add_user(U)
    bid = store.add_bill(SHARED_LEDGER, "電費", 800, 12)
    line = FakeLine()
    now = datetime(2026, 11, 12, 8, 0, tzinfo=TZ)

    line.fail = True
    assert run_daily_reminders(store, line, now)["failed"] == 1
    line.fail = False
    assert run_daily_reminders(store, line, now)["sent"] == 1  # retried

    store.mark_paid(bid, "2026-12", None)
    assert run_daily_reminders(store, line, datetime(2026, 12, 12, 8, 0, tzinfo=TZ))["sent"] == 0


# ---- webhook --------------------------------------------------------------
SECRET = "s3cret"


def _sign(body: bytes) -> str:
    return base64.b64encode(hmac.new(SECRET.encode(), body, hashlib.sha256).digest()).decode()


@pytest.fixture
def client(store):
    line = FakeLine()
    cfg = Config(channel_secret=SECRET, cron_token="tok")
    app = create_app(cfg, store=store, line=line)
    c = app.test_client()
    c.line, c.store = line, store
    return c


def _event(text, user=U, source_type="user", message_id="fixture-text-1"):
    return {
        "events": [
            {
                "type": "message",
                "replyToken": "rt",
                "source": {"type": source_type, "userId": user},
                "message": {"type": "text", "text": text, "id": message_id},
            }
        ]
    }


def test_webhook_rejects_bad_signature(client):
    body = json.dumps(_event("午餐 100")).encode()
    assert client.post("/callback", data=body, headers={"X-Line-Signature": "nope"}).status_code == 400
    assert client.post("/callback", data=body).status_code == 400


def test_webhook_records_expense_and_replies(client):
    body = json.dumps(_event("午餐 100")).encode()
    r = client.post("/callback", data=body, headers={"X-Line-Signature": _sign(body)})
    assert r.status_code == 200
    assert "已記帳" in client.line.replies[0][1]
    assert U in client.store.list_users()


def _group_event(text, group="Cgroup1", user=U, etype="message"):
    ev = {
        "type": etype,
        "replyToken": "rt",
        "source": {"type": "group", "groupId": group, "userId": user},
    }
    if etype == "message":
        ev["message"] = {"type": "text", "text": text, "id": "fixture-group-1"}
    return {"events": [ev]}


def _post(client, payload):
    body = json.dumps(payload).encode()
    return client.post("/callback", data=body, headers={"X-Line-Signature": _sign(body)})


def test_webhook_group_message_records_to_shared_ledger(client):
    assert _post(client, _group_event("午餐 100")).status_code == 200
    assert "已記帳" in client.line.replies[-1][1]
    assert "Cgroup1" in client.store.list_users()
    # the same ledger is visible from a 1:1 chat
    _post(client, _event("今天", user="Uother"))
    assert "午餐" in client.line.replies[-1][1]


def test_webhook_group_chatter_gets_no_reply(client):
    _post(client, _group_event("大家晚上好"))
    assert client.line.replies == []


def test_webhook_bot_joining_group_says_hello(client):
    _post(client, _group_event("", etype="join"))
    assert "共用同一本帳" in client.line.replies[-1][1]


def test_cron_endpoint_auth_and_run(client):
    client.store.add_user(U)
    assert client.get("/cron/daily-reminder").status_code == 403
    assert client.get("/cron/daily-reminder?token=wrong").status_code == 403
    ok = client.get("/cron/daily-reminder", headers={"X-Cron-Token": "tok"})
    assert ok.status_code == 200 and ok.get_json()["sent"] == 0


def test_cron_disabled_without_token(store):
    app = create_app(Config(channel_secret=SECRET), store=store, line=FakeLine())
    assert app.test_client().get("/cron/daily-reminder").status_code == 404


def test_redelivery_records_once_and_different_ids_with_same_text_both_apply(client):
    event = _event("午餐 123")
    assert _post(client, event).status_code == 200
    event["events"][0]["deliveryContext"] = {"isRedelivery": True}
    assert _post(client, event).status_code == 200
    assert len(client.line.replies) == 1
    assert _post(client, _event("午餐 123", message_id="fixture-text-2")).status_code == 200
    assert len(client.line.replies) == 2
    entries = client.store.expenses_between(SHARED_LEDGER, date(2000, 1, 1), date(2100, 1, 1))
    assert [e["amount"] for e in entries] == [123, 123]


def test_text_event_rolls_back_claim_and_expense_together(client, monkeypatch):
    add = client.store.add_expense
    def fail_after_insert(*args):
        add(*args)
        raise RuntimeError("interrupted transaction")
    monkeypatch.setattr(client.store, "add_expense", fail_after_insert)
    event = _event("午餐 123")
    assert _post(client, event).status_code == 503
    monkeypatch.setattr(client.store, "add_expense", add)
    assert _post(client, event).status_code == 200
    entries = client.store.expenses_between(SHARED_LEDGER, date(2000, 1, 1), date(2100, 1, 1))
    assert [e["amount"] for e in entries] == [123]


def test_failed_reply_does_not_replay_committed_ledger(client, monkeypatch):
    def lost_reply(*args):
        raise RuntimeError("reply transport failed")
    monkeypatch.setattr(client.line, "reply", lost_reply)
    event = _event("午餐 123")
    assert _post(client, event).status_code == 200
    assert _post(client, event).status_code == 200
    entries = client.store.expenses_between(SHARED_LEDGER, date(2000, 1, 1), date(2100, 1, 1))
    assert [e["amount"] for e in entries] == [123]
