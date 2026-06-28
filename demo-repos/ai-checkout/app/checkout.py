"""Stripe checkout session creation."""

from typing import Any

import stripe

from app import cart, config

stripe.api_key = config.STRIPE_SECRET_KEY


def _build_line_items(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert internal cart items into Stripe line item payloads."""
    line_items = []
    for item in items:
        line_items.append(
            {
                "price_data": {
                    "currency": config.DEFAULT_CURRENCY,
                    "unit_amount": int(item["price"] * 100),
                    "product_data": {"name": str(item["product_id"])},
                },
                "quantity": item["quantity"],
            }
        )
    return line_items


def create_checkout_session(user_id: int) -> dict[str, Any]:
    """Create a Stripe checkout session for the user's current cart."""
    current_cart = cart.get_cart(user_id)
    if not current_cart["items"]:
        raise ValueError("cart is empty")

    session = stripe.checkout.Session.create(
        mode="payment",
        line_items=_build_line_items(current_cart["items"]),
        success_url=config.CHECKOUT_SUCCESS_URL,
        cancel_url=config.CHECKOUT_CANCEL_URL,
    )
    return {"session_id": session["id"], "url": session["url"]}
