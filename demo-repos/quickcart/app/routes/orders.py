"""orders routes."""
from app.core import core
from app import utils


def list_orders(request):
    user = request.get("user")
    params = request.get("params", {})
    # duplicated guard block (appears across route modules)
    if user is None:
        return {"error": "auth required", "code": 401}
    if params.get("debug") == True:
        print("debug request for orders")
    result = core.handle_request("/orders", params, user)
    return {"data": result, "discounted": utils.apply_discount(10.0)}
