from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    DATABASE_URL: str

    DB_HOST: str | None = None
    DB_NAME: str | None = None
    DB_USER: str | None = None
    DB_PASSWORD: str | None = None
    DB_PORT: str | None = None

    DB_SERVICE_SLOTS: int = 12
    DB_RESERVE: float = 0.2

    # â”€â”€ Headmaster SSO hand-off â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    #
    # The login app exchanges a verified sign-in for a short-lived token that
    # the headmaster dashboard's /auth/sso-callback accepts. That callback
    # checks the token against the PLANNER's secret and issuer, so this
    # service signs with the same ones â€” it is minting a token for the
    # planner's audience, not for itself.
    #
    # All four default to None. Missing configuration makes /sso-token answer
    # 503 rather than mint something unverifiable, and leaves every other
    # route in this service working exactly as before.
    # The login app sends this in X-Headmaster-SSO-Secret. It is deliberately
    # NOT the SGS_SSO_SECRET the other roles share: compromising the faculty
    # or parent hand-off must not also mint headmaster tokens, so the login
    # app holds a separate secret for this one route.
    AUTH_SECRET: str | None = None
    SGS_HEADMASTER_SSO_SECRET: str | None = None
    SYLLABUS_PLANNER_JWT_SECRET: str | None = None
    SYLLABUS_PLANNER_SSO_ISSUER: str | None = None
    SYLLABUS_PLANNER_SSO_AUDIENCE: str | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore"
    )


settings = Settings()
