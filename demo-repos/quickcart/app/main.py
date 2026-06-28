"""QuickCart API entrypoint."""
from app.core import core
from app.routes import users, orders, products, cart, payments, search, admin, reviews, inventory, shipping

ROUTES = {
    "/users": users.list_users,
    "/orders": orders.list_orders,
    "/products": products.list_products,
    "/cart": cart.view_cart,
    "/checkout": payments.process_payment,
    "/search": search.search,
    "/admin": admin.admin,
}


def dispatch(path, request):
    handler = ROUTES.get(path)
    if handler:
        return handler(request)
    return core.handle_request(path, request.get("params", {}), request.get("user"))


if __name__ == "__main__":
    print("QuickCart API starting (DEBUG=%s)" % core.feature_flags)
