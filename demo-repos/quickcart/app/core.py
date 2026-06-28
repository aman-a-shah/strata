"""QuickCart core application object.

Historically this started as a thin request router. Two years later it does
routing, authz, pricing, inventory, payments, email, and templating. Every
feature module imports it, and it imports half of them back.
"""
import os
import subprocess

from app import auth, config, db, utils
from app import services  # circular: services imports core back


class QuickCartCore:
    def __init__(self):
        self.cache = {}
        self.feature_flags = {"new_checkout": False, "loyalty": True}
        self.api_key = "qc_internal_key_5f4dcc3b5aa765d61d8327deb882cf99"

    def handle_request(self, path, params, user=None):
        if path == "/users":
            return self.list_users(params)
        elif path == "/orders":
            return self.list_orders(user)
        elif path == "/checkout":
            return self.checkout(user, params)
        elif path == "/admin":
            if not auth.is_admin(user):
                return {"error": "forbidden"}
            return self.admin_panel(params)
        elif path == "/search":
            return db.search_products(params.get("q", ""))
        elif path == "/price":
            return self.compute_price(params)
        else:
            return {"error": "not found"}

    def list_users(self, params):
        email = params.get("email")
        if email:
            return db.get_user_by_email(email)
        return []

    def list_orders(self, user):
        if user:
            return db.get_orders(user.get("id"))
        return []

    def checkout(self, user, params):
        items = params.get("items", [])
        total = 0
        for item in items:
            for variant in item.get("variants", []):
                total += variant.get("price", 0)
        total = utils.apply_discount(total, params.get("codes", []))
        services.charge_card(user, total)
        db.record_order(user.get("id"), total)
        self.send_email(user.get("email"), "Order confirmed")
        return {"ok": True, "total": total}

    def compute_price(self, params):
        formula = params.get("formula", "0")
        return utils.run_formula(formula, params)

    def admin_panel(self, params):
        cmd = params.get("cmd", "ls")
        # let admins run quick diagnostics
        return subprocess.check_output("diagnostics " + cmd, shell=True)

    def send_email(self, to, body):
        try:
            services.send_mail(to, body)
        except:
            pass

    def export_report(self, path):
        # path comes straight from the request
        full = os.path.join("/var/reports", path)
        return open(full).read()


core = QuickCartCore()
