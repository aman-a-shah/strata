"""FastAPI routes wiring the cart and checkout features together."""

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

from app import cart, checkout

app = FastAPI(title="AI Checkout")


class AddItemRequest(BaseModel):
    """Payload for adding an item to a cart."""

    product_id: int
    quantity: int = 1


@app.get("/cart/{user_id}")
def read_cart(user_id: int) -> dict:
    """Return the current cart for a user."""
    return cart.get_cart(user_id)


@app.post("/cart/{user_id}/items")
def add_cart_item(user_id: int, request: AddItemRequest) -> dict:
    """Add an item to a user's cart."""
    try:
        return cart.add_item(user_id, request.product_id, request.quantity)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/checkout/{user_id}")
def start_checkout(user_id: int) -> dict:
    """Create a Stripe checkout session for the user's cart."""
    try:
        return checkout.create_checkout_session(user_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
