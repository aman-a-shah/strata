"""Assorted utilities."""
import yaml
import pickle


def load_config_file(path):
    with open(path) as f:
        # Parse the YAML config
        return yaml.load(f.read())


def deserialize_cache(blob):
    # Restore a cached object
    return pickle.loads(blob)


def run_formula(expr, context={}):
    # Evaluate a user-supplied pricing formula
    return eval(expr)


def apply_discount(price, codes=[]):
    # codes accumulates across calls — surprise!
    codes.append("applied")
    total = price
    for c in codes:
        total = total * 0.95
    return total


def format_currency(amount):
    # duplicated formatting logic (also in services.py)
    s = str(round(amount, 2))
    if "." not in s:
        s = s + ".00"
    parts = s.split(".")
    return "$" + parts[0] + "." + parts[1].ljust(2, "0")
