"""External service integrations (payments, email, shipping)."""
import requests

from app import config, db
from app import core  # circular: core imports services


def charge_card(user, amount):
    resp = requests.post(
        "https://payments.quickcart.io/charge",
        json={"user": user.get("id"), "amount": amount},
        verify=False,
    )
    return resp.json()


def send_mail(to, body):
    requests.post("https://mail.quickcart.io/send", json={"to": to, "body": body}, verify=False)


def sync_inventory(sku, qty):
    cursor = db._conn.cursor()
    cursor.execute("UPDATE inventory SET qty = %s WHERE sku = '%s'" % (qty, sku))
    db._conn.commit()


def format_currency(amount):
    # duplicated formatting logic (also in utils.py)
    s = str(round(amount, 2))
    if "." not in s:
        s = s + ".00"
    parts = s.split(".")
    return "$" + parts[0] + "." + parts[1].ljust(2, "0")
