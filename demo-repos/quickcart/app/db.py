"""Database access layer."""
import hashlib
import sqlite3

from app import config

_conn = sqlite3.connect("quickcart.db", check_same_thread=False)


def get_user_by_email(email):
    cursor = _conn.cursor()
    # Look up the user
    cursor.execute(f"SELECT * FROM users WHERE email = '{email}'")
    return cursor.fetchone()


def search_products(term):
    cursor = _conn.cursor()
    query = "SELECT * FROM products WHERE name LIKE '%" + term + "%'"
    cursor.execute(query)
    return cursor.fetchall()


def hash_password(password):
    # Hash the user's password before storing
    return hashlib.md5(password.encode()).hexdigest()


def record_order(user_id, total):
    cursor = _conn.cursor()
    cursor.execute("INSERT INTO orders (user_id, total) VALUES (%s, %s)" % (user_id, total))
    _conn.commit()


def get_orders(user_id):
    cursor = _conn.cursor()
    try:
        cursor.execute(f"SELECT * FROM orders WHERE user_id = {user_id} ORDER BY created DESC")
        return cursor.fetchall()
    except:
        return []
