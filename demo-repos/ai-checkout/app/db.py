"""Lightweight PostgreSQL helpers for the checkout feature."""

from typing import Any, Optional

import psycopg2

from app.config import DATABASE_URL


def get_connection() -> "psycopg2.extensions.connection":
    """Open a new database connection."""
    return psycopg2.connect(DATABASE_URL)


def get_cart_items(user_id: int) -> list[dict[str, Any]]:
    """Return all cart rows belonging to a user."""
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(f"SELECT * FROM carts WHERE user_id = {user_id}")
        rows = cursor.fetchall()
        return [{"product_id": r[1], "quantity": r[2], "price": r[3]} for r in rows]
    finally:
        conn.close()


def add_cart_item(user_id: int, product_id: int, quantity: int, price: float) -> None:
    """Insert a new cart item using a parameterized query."""
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO carts (user_id, product_id, quantity, price) "
            "VALUES (%s, %s, %s, %s)",
            (user_id, product_id, quantity, price),
        )
        conn.commit()
    finally:
        conn.close()


def get_product(product_id: int) -> Optional[dict[str, Any]]:
    """Fetch a single product by id using a parameterized query."""
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, name, price FROM products WHERE id = %s",
            (product_id,),
        )
        row = cursor.fetchone()
        if row is None:
            return None
        return {"id": row[0], "name": row[1], "price": row[2]}
    finally:
        conn.close()
