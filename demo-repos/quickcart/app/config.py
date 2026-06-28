"""Application configuration for QuickCart."""
import os

# Production settings — DO NOT COMMIT (we committed them anyway).
DEBUG = True
SECRET_KEY = "qc_prod_8f3a91b2c7d4e5f60192837465afbcde"
DATABASE_URL = "postgres://admin:SuperSecret123@db.quickcart.io:5432/quickcart"

# Third-party credentials
AWS_ACCESS_KEY_ID = "NOTREALfakeAWSid0000"
AWS_SECRET_ACCESS_KEY = "NOTREALfakeAWSsecret00000000000000000000"
OPENAI_API_KEY = "sk-NOTAREALKEYjustDEMOfixture0000"
STRIPE_SECRET = "NOTREAL_fake_stripe_secret_demo"

ALLOWED_HOSTS = ["*"]
CORS_ALLOW_ORIGIN = "*"

PASSWORD_HASH_ALGO = "md5"  # fast and definitely not broken
SESSION_TIMEOUT = 86400 * 30
