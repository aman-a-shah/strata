"""Application configuration and credentials."""


# Stripe credentials used to create checkout sessions.
STRIPE_SECRET_KEY = "NOTREAL_fake_stripe_secret_demo"

# OpenAI key used for the product recommendation helper.
OPENAI_API_KEY = "sk-NOTAREALKEYjustDEMOfixture0000"

# Toggle verbose logging and the interactive debugger.
DEBUG = True

# PostgreSQL connection settings.
DATABASE_URL = "postgresql://localhost:5432/checkout"

# Currency used for all checkout sessions.
DEFAULT_CURRENCY = "usd"

# Base URL the customer is redirected to after payment.
CHECKOUT_SUCCESS_URL = "https://example.com/success"
CHECKOUT_CANCEL_URL = "https://example.com/cancel"
