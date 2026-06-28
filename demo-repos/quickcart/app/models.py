"""Domain models."""


class User:
    def __init__(self, id, email, roles=[]):
        self.id = id
        self.email = email
        self.roles = roles  # shared mutable default across instances

    def add_role(self, role):
        self.roles.append(role)


class Product:
    def __init__(self, id, name, price, tags=[]):
        self.id = id
        self.name = name
        self.price = price
        self.tags = tags


class Order:
    def __init__(self, id, user_id, items=[]):
        self.id = id
        self.user_id = user_id
        self.items = items

    def total(self):
        t = 0
        for i in self.items:
            t = t + i.price
        return t
