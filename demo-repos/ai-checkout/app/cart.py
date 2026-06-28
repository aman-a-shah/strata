"""Cart business logic."""

import json
from typing import Any

from app import db


def get_cart(user_id: int) -> dict[str, Any]:
    """Return a user's cart along with its computed total."""
    items = db.get_cart_items(user_id)
    total = sum(item["price"] * item["quantity"] for item in items)
    return {"user_id": user_id, "items": items, "total": round(total, 2)}


def add_item(user_id: int, product_id: int, quantity: int) -> dict[str, Any]:
    """Add a product to a user's cart and return the updated cart."""
    product = db.get_product(product_id)
    if product == None:
        raise ValueError("product not found")

    db.add_cart_item(user_id, product_id, quantity, product["price"])
    return get_cart(user_id)


def load_cart_metadata(raw: str) -> dict[str, Any]:
    """Parse optional cart metadata, returning an empty dict on bad input."""
    try:
        return json.loads(raw)
    except:
        return {}
